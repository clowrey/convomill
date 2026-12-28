#!/usr/bin/env bash
# run-web.sh - ConvoMill web console: the service and, if wanted, its window.
#
#   run-web.sh --demo             mock machine; needs only Python 3.10 or newer
#   run-web.sh --attach           attach to the LinuxCNC that is already running
#   run-web.sh ... --no-window    service only (open the address it prints in any browser)
#   run-web.sh ... --fullscreen   full-screen window (the machine's touchscreen); F11 leaves it
#   run-web.sh ... --no-gpu       window without WebGL (2D preview only)
#   run-web.sh ... --port N       service port (default 8090, or DP_WEB_PORT)
#
# Where the window can't open, it says why and goes on serving the page. Ctrl+C stops it.
# With LinuxCNC installed it runs python3 directly; else --attach goes through linuxcnc/get-linuxcnc/lcnc-env.sh
# (the unpacked LinuxCNC). LinuxCNC can also start the console itself: see display.sh.
set -euo pipefail
HERE=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)
LC=$(dirname "$HERE")/linuxcnc
MODE="" WINDOW=1 FS="" NOGPU="" PORT=${DP_WEB_PORT:-8090}
while [[ $# -gt 0 ]]; do
  case $1 in
    --demo) MODE=demo; shift ;;
    --attach) MODE=attach; shift ;;
    --no-window) WINDOW=0; shift ;;
    --fullscreen) FS=--fullscreen; shift ;;
    --no-gpu) NOGPU=--no-gpu; shift ;;
    --port) PORT=${2:?--port needs a number}; shift 2 ;;
    -h|--help) sed -n '2,14p' "$0" | sed 's/^# \{0,1\}//'; exit 0 ;;
    *) echo "Unknown argument: $1 (see --help)" >&2; exit 2 ;;
  esac
done
[[ -n $MODE ]] || { echo "Give --demo or --attach" >&2; exit 2; }
[[ $PORT =~ ^[0-9]+$ ]] || { echo "The port has to be a number: $PORT" >&2; exit 2; }
command -v python3 >/dev/null || { echo "run-web.sh: needs Python 3.10 or newer (python3)" >&2; exit 2; }
python3 -c 'import sys; sys.exit(sys.version_info < (3, 10))' || { echo "run-web.sh: needs Python 3.10 or newer, this is $(python3 -V)" >&2; exit 2; }

SRV_ARGS=(--port "$PORT" --host "${DP_WEB_HOST:-127.0.0.1}")   # DP_WEB_HOST=0.0.0.0: reachable from the network (docs/security.md)
ENV_HOME=$HOME
if [[ $MODE == demo ]]; then
  SRV_ARGS+=(--demo)
else
  TASK=$(pgrep -x milltask | head -1 || true)
  [[ -n $TASK ]] || { echo "LinuxCNC is not running. Start your LinuxCNC first, as always, then this command once more." >&2; exit 2; }
  [[ -O /proc/$TASK ]] || { echo "LinuxCNC was started by the user $(stat -c %U "/proc/$TASK"). Give this command as the same user." >&2; exit 2; }
  INI=$(tr '\0' '\n' < "/proc/$TASK/cmdline" | sed -n '3p')
  # io keeps the tool table mmap in its HOME; the service must use the same HOME
  IOPID=$(pgrep -x io | head -1 || true)
  [[ -n $IOPID ]] && ENV_HOME=$(tr '\0' '\n' < "/proc/$IOPID/environ" | sed -n 's/^HOME=//p')
  SRV_ARGS+=(--attach -ini "$INI")
fi

# Installed LinuxCNC: its Python modules and GTK are the system's. Otherwise: the sandbox with the
# unpacked LinuxCNC (it exits with a message when that is not set up). The demo's service needs neither;
# its window takes GTK from the sandbox where there is one.
LCNC=(env LCNC_DIE_WITH_PARENT=1 bash "$LC/get-linuxcnc/lcnc-env.sh")
command -v linuxcnc >/dev/null 2>&1 && LCNC=()
# one that somebody built from its source, and runs from its own folder: this terminal has to know it as well
if [[ $MODE == attach && ${#LCNC[@]} -gt 0 && ! -x ${LCNC_PREFIX:-$HOME/opt/linuxcnc-2.9.4}/usr/bin/rtapi_app ]]; then
  echo "LinuxCNC runs, but this terminal doesn't know it. In the folder where you built it, type:  . scripts/rip-environment" >&2
  echo "Then give this command once more, in the same terminal." >&2
  exit 2
fi
WRAP=("${LCNC[@]}") KWRAP=("${LCNC[@]}")
if [[ $MODE == demo ]]; then
  WRAP=()
  [[ -x ${LCNC_PREFIX:-$HOME/opt/linuxcnc-2.9.4}/usr/bin/rtapi_app ]] || KWRAP=()
fi

# true when something answers on the port. The 1 s limit: under WSL a closed local port may give no answer at all.
# shellcheck disable=SC2016  # $0 is for the inner bash
answers() { timeout 1 bash -c 'exec 3<>"/dev/tcp/127.0.0.1/$0"' "$PORT" 2>/dev/null; }

if answers; then
  echo "run-web.sh: port $PORT is already in use, maybe by an earlier console. Stop that one, or give another: --port 8091" >&2
  exit 1
fi
"${WRAP[@]}" env HOME="$ENV_HOME" python3 "$HERE/server.py" "${SRV_ARGS[@]}" &
SRV=$!
trap 'kill $SRV 2>/dev/null || true' EXIT
trap 'exit 130' INT TERM
UP=0 T0=$SECONDS
while (( SECONDS - T0 < 60 )); do
  answers && { UP=1; break; }
  kill -0 $SRV 2>/dev/null || break
  sleep 0.1
done
if [[ $UP -eq 0 ]]; then
  echo "run-web.sh: the console did not start; see its messages above." >&2
  exit 1
fi

if [[ $WINDOW -eq 1 ]]; then
  # Development PC: WebKitGTK's typelib unpacked without root under ~/opt/webkit-gi. On the machine
  # PC the package gir1.2-webkit2-4.1 provides it and this directory does not exist.
  WK="$HOME/opt/webkit-gi/usr/lib/x86_64-linux-gnu/girepository-1.0"
  [[ -d $WK ]] && export GI_TYPELIB_PATH="$WK${GI_TYPELIB_PATH:+:$GI_TYPELIB_PATH}"
  KIOSK_ARGS=("http://127.0.0.1:$PORT/")
  [[ -n $FS ]] && KIOSK_ARGS+=("$FS")
  [[ -n $NOGPU ]] && KIOSK_ARGS+=("$NOGPU")
  # on the development PC GTK's typelibs come from LinuxCNC's GUI deps in the same sandbox
  "${KWRAP[@]}" env GI_TYPELIB_PATH="${GI_TYPELIB_PATH:-}" GDK_BACKEND=x11 python3 "$HERE/kiosk.py" "${KIOSK_ARGS[@]}" && exit 0
  echo "run-web.sh: no window. Open the page in a browser instead." >&2
fi
echo "Open http://127.0.0.1:$PORT/ in a browser on this computer. Ctrl+C stops it."
R=0
wait $SRV || R=$?
if [[ $MODE == attach ]]; then
  for _ in 1 2 3 4 5 6; do pgrep -x milltask >/dev/null || break; sleep 0.5; done
  pgrep -x milltask >/dev/null || echo "LinuxCNC has ended, and ConvoMill with it. Start LinuxCNC, then give this command once more." >&2
fi
exit $R
