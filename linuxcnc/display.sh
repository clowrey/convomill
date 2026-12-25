#!/usr/bin/env bash
# display.sh - LinuxCNC [DISPLAY] program for the web console.
#
#   [DISPLAY] DISPLAY = ../display.sh [--fullscreen] [--no-gpu]
#
# LinuxCNC starts it as "display.sh -ini FILE [arguments of the DISPLAY line]". It starts the
# machine service attached to that LinuxCNC and the WebKit window; when the window closes, the
# service stops and LinuxCNC shuts down. Unknown arguments are ignored.
#
#   --fullscreen   the window fills the screen (F11 leaves full screen; Alt+F4 closes it)
#   --no-gpu       no WebGL and no accelerated compositing (2D preview only)
#
# It needs python3 with LinuxCNC's modules and, for the window, the GTK 3 and WebKit2 4.1
# typelibs (python3-gi, gir1.2-gtk-3.0, gir1.2-webkit2-4.1); nothing from ~/opt. Used by run.sh.
#
# Environment:
#   DP_WEB_PORT        service port (default 8090)
#   DP_WEB_HOST        address the service listens on. Default 127.0.0.1: this PC only.
#                      0.0.0.0 also serves other computers on the network: anybody there can watch and stop the
#                      machine, and run it with the password (README.md, The login). Never the internet.
#   DP_WEB_NO_WINDOW   1: service only (another front end, e.g. linuxcnc/convomill-raw, connects. That one can't log in:
#                      on a real machine it only watches and stops)
#   DP_WEB_WINDOWED    1: a normal window even when the DISPLAY line says --fullscreen
#   DP_WEB_NO_GPU      1: as --no-gpu
HERE=$(cd "$(dirname "${BASH_SOURCE[0]}")/../server" && pwd)
INI="" FS="" NOGPU="" PORT=${DP_WEB_PORT:-8090}
while [[ $# -gt 0 ]]; do
  case $1 in
    -ini) INI=${2:-}; shift; [[ $# -gt 0 ]] && shift ;;
    --fullscreen) FS=--fullscreen; shift ;;
    --no-gpu) NOGPU=--no-gpu; shift ;;
    *) shift ;;
  esac
done
[[ -n ${DP_WEB_WINDOWED:-} ]] && FS=""
[[ -n ${DP_WEB_NO_GPU:-} ]] && NOGPU=--no-gpu

# true when the port accepts a connection. The 1 s limit is for PCs where a closed local port does
# not refuse at once (seen once on the development PC under WSL); normally the answer is immediate.
# shellcheck disable=SC2016  # $0 is for the inner bash
answers() { timeout 1 bash -c 'exec 3<>"/dev/tcp/127.0.0.1/$0"' "$PORT" 2>/dev/null; }

# A service left on the port would be shown in the window in place of this LinuxCNC: refuse.
if answers; then
  echo "display.sh: port $PORT is already in use (an earlier console service?). Stop it, or set DP_WEB_PORT." >&2
  exit 1
fi
python3 "$HERE/server.py" --attach -ini "$INI" --port "$PORT" --host "${DP_WEB_HOST:-127.0.0.1}" &
SRV=$!
trap 'kill $SRV 2>/dev/null || true' EXIT
UP=0 T0=$SECONDS
while (( SECONDS - T0 < 30 )); do      # the service needs a few seconds to attach to LinuxCNC
  answers && { UP=1; break; }
  kill -0 $SRV 2>/dev/null || break
  sleep 0.1
done
if [[ $UP -eq 0 ]]; then
  echo "display.sh: the console service (server.py) did not start on port $PORT; see its messages above." >&2
  exit 1
fi
if [[ -n ${DP_WEB_NO_WINDOW:-} ]]; then wait $SRV; exit; fi

# Development PC only: WebKit's typelib unpacked without root under ~/opt/webkit-gi. run-native.sh
# changes HOME, so the account's real home directory is tried too. Absent on the machine PC, where
# the system package gir1.2-webkit2-4.1 provides it.
for h in "$HOME" "$(getent passwd "$(id -u)" | cut -d: -f6)"; do
  d="$h/opt/webkit-gi/usr/lib/x86_64-linux-gnu/girepository-1.0"
  if [[ -d $d ]]; then export GI_TYPELIB_PATH="$d${GI_TYPELIB_PATH:+:$GI_TYPELIB_PATH}"; break; fi
done
KIOSK_ARGS=("http://127.0.0.1:$PORT/")
[[ -n $FS ]] && KIOSK_ARGS+=("$FS")
[[ -n $NOGPU ]] && KIOSK_ARGS+=("$NOGPU")
rc=0
python3 "$HERE/kiosk.py" "${KIOSK_ARGS[@]}" || rc=$?
if [[ $rc -ne 0 ]]; then
  echo "display.sh: the console window ended with an error (exit $rc); LinuxCNC shuts down now." >&2
  echo "            Missing WebKit? sudo apt install gir1.2-webkit2-4.1 gir1.2-gtk-3.0 python3-gi" >&2
fi
exit $rc
