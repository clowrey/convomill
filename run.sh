#!/usr/bin/env bash
# run.sh - ConvoMill on this computer.
#
#   bash run.sh --demo              look at it: a mock machine, needs only Python 3.10 or newer
#   bash run.sh                     LinuxCNC with a simulated machine + the console in a window
#   bash run.sh --no-window         the same without the window: open http://127.0.0.1:8090/
#   bash run.sh --port 8091 ...     another port (DP_WEB_PORT does the same)
#   bash run.sh --clean ...         first end what a killed LinuxCNC left running
#
# Ctrl+C stops it. DP_WEB_HOST=0.0.0.0 also serves other computers on the network: read docs/security.md first.
# The simulated machine uses the LinuxCNC that is installed, or else the one that linuxcnc/get-linuxcnc/setup-rs274.sh
# unpacks (linuxcnc/get-linuxcnc/lcnc-env.sh runs it). Its tools, zeros, settings and your own programs are kept in
# ~/.local/share/convomill (CONVOMILL_DATA: another folder); delete that folder to begin again.
set -euo pipefail
REPO=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)
LC=$REPO/linuxcnc

DEMO=0 CLEAN=0 PASS=()
while [[ $# -gt 0 ]]; do
  case $1 in
    --demo) DEMO=1 ;;
    --no-window) export DP_WEB_NO_WINDOW=1; PASS+=("$1") ;;
    --port) export DP_WEB_PORT=${2:?--port needs a number}; shift ;;
    --clean) CLEAN=1 ;;
    -h|--help) sed -n '2,13p' "$0" | sed 's/^# \{0,1\}//'; exit 0 ;;
    *) echo "Unknown argument: $1 (see --help)" >&2; exit 2 ;;
  esac
  shift
done
(( DEMO )) && exec bash "$REPO/server/run-web.sh" --demo "${PASS[@]}"

LCNC=(bash "$LC/get-linuxcnc/lcnc-env.sh")
if command -v linuxcnc >/dev/null 2>&1; then LCNC=(); fi
"${LCNC[@]}" true      # says what is missing, and ends here

if pgrep -x linuxcncsvr >/dev/null && pgrep -x milltask >/dev/null; then
  echo "LinuxCNC is already running. Close it first. Or, to use the page with it: bash server/run-web.sh --attach --no-window" >&2
  exit 2
fi
LEFT=$(for p in milltask io linuxcncsvr rtapi_app; do if pgrep -x "$p" >/dev/null; then echo "$p"; fi; done | tr "\n" " ")
if [[ -n $LEFT ]] && ! (( CLEAN )); then
  echo "Parts of LinuxCNC are running here: $LEFT" >&2
  echo "If somebody is working with HAL or a machine on this computer, leave them. If a LinuxCNC that was killed" >&2
  echo "left them behind, this ends them and starts: bash run.sh --clean" >&2
  exit 2
fi
# leftovers of a LinuxCNC that was killed: processes, then its shared memory and semaphores
for p in $LEFT; do pkill -9 -x "$p" 2>/dev/null || true; done
"${LCNC[@]}" halrun -U 2>/dev/null || true
rm -f /tmp/linuxcnc.lock
for k in 0x000003e9 0x000003ea 0x000003eb 0x000003ec 0x000003ed 0x00000064 0x48414c32 0x48484c34; do
  for id in $(ipcs -m 2>/dev/null | awk -v k="$k" '$1 == k && $6 == 0 {print $2}'); do ipcrm -m "$id" 2>/dev/null || true; done
done
for k in 0x000003e9 0x000003ea 0x000003eb 0x000003ec 0x000003ed; do ipcrm -S "$k" 2>/dev/null || true; done

# LinuxCNC runs from a temporary copy of the config; what the shop has set stays in $DATA
DATA=${CONVOMILL_DATA:-${XDG_DATA_HOME:-$HOME/.local/share}/convomill}
mkdir -p "$DATA/home"
[[ -s $DATA/tool.tbl ]] || cp "$LC/practice-machine/tool.tbl" "$DATA/tool.tbl"
[[ -e $DATA/convomill-sim.var ]] || : >"$DATA/convomill-sim.var"
PROGRAMS=$(python3 "$REPO/server/programs/own_programs.py" "$DATA/programs")
T=$(mktemp -d)

# what this run started, also when LinuxCNC's own start script has gone: by a word in its environment
ours() {
  local d
  for d in /proc/[0-9]*; do
    if [[ -O $d ]] && grep -qzxF "CONVOMILL_RUN=$T" "$d/environ" 2>/dev/null; then echo "${d#/proc/}"; fi
  done
}
finish() {
  trap '' INT TERM
  local t=$SECONDS left
  while left=$(ours); [[ -n $left ]] && (( SECONDS - t < 15 )); do sleep 0.3; done
  if [[ -n $left ]]; then
    kill $left 2>/dev/null || true; sleep 1
    left=$(ours); [[ -z $left ]] || kill -9 $left 2>/dev/null || true
    rm -f /tmp/linuxcnc.lock
  fi
  rm -rf "$T"
}
trap finish EXIT
trap 'exit 130' INT TERM

mkdir -p "$T/r/linuxcnc" "$T/r/examples"
ln -s "$REPO/linuxcnc/subroutines" "$T/r/linuxcnc/subroutines"
ln -s "$REPO/translator" "$T/r/translator"
ln -s "$REPO/examples/programs" "$T/r/examples/programs"
for d in ngcgui mfiles convomill-toolchange.hal; do
  [[ -e $LC/$d ]] && ln -s "$LC/$d" "$T/r/linuxcnc/$d"
done
cp -r "$LC/practice-machine" "$T/r/linuxcnc/practice-machine"
rm -f "$T/r/linuxcnc/practice-machine"/*.var*
INI=$T/r/linuxcnc/practice-machine/practice-machine.ini
printf '#!/usr/bin/env bash\nexec %q "$@"\n' "$LC/display.sh" >"$T/display-launch.sh"
chmod +x "$T/display-launch.sh"
sed -i -e "s|^DISPLAY = .*|DISPLAY = $T/display-launch.sh|" \
       -e '/^INTRO_/d' \
       -e "s|^TOOL_TABLE = .*|TOOL_TABLE = $DATA/tool.tbl|" \
       -e "s|^PARAMETER_FILE = .*|PARAMETER_FILE = $DATA/convomill-sim.var|" \
       -e "s|^PROGRAM_PREFIX = .*|PROGRAM_PREFIX = $PROGRAMS|" \
       -e 's|^HALFILE = LIB:axis_manualtoolchange.hal$|HALFILE = ../convomill-toolchange.hal|' "$INI"

echo "Starting LinuxCNC with a simulated machine. The page: http://127.0.0.1:${DP_WEB_PORT:-8090}/  Ctrl+C stops it."
# HOME: io keeps the tool table mmap there, and the console service must use the same one
"${LCNC[@]}" env HOME="$DATA/home" CONVOMILL_RUN="$T" linuxcnc -r "$INI"
