#!/usr/bin/env bash
# run-probe-check.sh - zero with a touch probe on LinuxCNC's own motion: the simulated mill with a pretend probe and block
# (probe_part.comp) and the console's service; probe_check.py asks for the finds as the page does and holds what was set
# against where the pretend block really is. No window.
#
# Usage (WSL/Linux):  bash tests/linuxcnc/run-probe-check.sh [--metric] [setter] [NAME OF A TEST ...]
#   sizes, sizes_end, piece, piece_page, tip_width: what is measured on a clamped piece (server/measuring/part_probe.py)
#   tight: a tight bore with a worn cutter: up to the stop, measured, and the last cuts (tight_check.py)
#   setter: the tool setter in its place (setter_check.py), on a machine whose Z goes up to 1 in only: that saves waiting
#
# It runs in process and shared-memory namespaces of its own, as live-sim.sh does: another LinuxCNC on this computer is not
# touched. It has a /tmp of its own too: LinuxCNC's lock file lies there. PROBE_CHECK_PORT: the service's port (default: a free one).
set -uo pipefail
HERE=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)
REPO=$(cd "$HERE/../.." && pwd)
if [[ ${1:-} != --inside ]]; then
  exec unshare --user --map-current-user --keep-caps --ipc --pid --fork --kill-child --mount --mount-proc \
    bash -c 'mount -t tmpfs tmpfs /tmp && exec setpriv --ambient-caps=-all --inh-caps=-all bash "$@"' probe-check "$HERE/run-probe-check.sh" --inside "$@"
fi
shift
METRIC=0
if [[ ${1:-} == --metric ]]; then METRIC=1; shift; fi
CHECK=probe_check.py
if [[ ${1:-} == setter ]]; then CHECK=setter_check.py; shift; fi
if [[ ${1:-} == tight ]]; then CHECK=tight_check.py; shift; fi

T=$(mktemp -d)
trap 'rm -rf "${T:?}"' EXIT
mkdir -p "$T/mods" "$T/r/linuxcnc/practice-machine" "$T/r/examples/programs" "$T/home"
cp "$HERE/probe_part.comp" "$T/mods/"
( cd "$T/mods" && bash "$REPO/linuxcnc/get-linuxcnc/lcnc-env.sh" halcompile --compile probe_part.comp ) >"$T/comp.txt" 2>&1
[[ -f $T/mods/probe_part.so ]] || { cat "$T/comp.txt"; echo "probe_part.comp did not compile"; exit 2; }
for d in linuxcnc/subroutines translator; do ln -s "$REPO/$d" "$T/r/$d"; done
for d in ngcgui mfiles convomill-toolchange.hal; do ln -s "$REPO/linuxcnc/$d" "$T/r/linuxcnc/$d"; done
D=$T/r/linuxcnc/practice-machine
cp "$REPO"/linuxcnc/practice-machine/{practice-machine.ini,practice-machine.hal,pretend_probe.py,tool.tbl} "$D/"
cat >"$D/probe-part.hal" <<'HAL'
loadrt probe_part
addf probe-part.0 servo-thread
unlinkp motion.probe-input
net x-pos => probe-part.0.x
net y-pos => probe-part.0.y
net z-pos => probe-part.0.z
net touches probe-part.0.touch => motion.probe-input
HAL
printf '#!/bin/sh\nexec python3 "%s" "$@"\n' "$HERE/$CHECK" >"$T/display.sh"
chmod +x "$T/display.sh"
python3 -I - "$D/practice-machine.ini" "$T/display.sh" "$METRIC" "$CHECK" <<'PY' || exit 2
import re, sys
ini, display, metric, check = sys.argv[1:]
t = open(ini).read()
t, n = re.subn(r"(?m)^DISPLAY = .*$", f"DISPLAY = {display}", t)
t, m = re.subn(r"(?m)^HALFILE = LIB:axis_manualtoolchange\.hal$", "HALFILE = ../convomill-toolchange.hal\nHALFILE = probe-part.hal", t)
if (n, m) != (1, 1):
    sys.exit(f"practice-machine.ini is not as expected ({n}, {m})")
if check == "setter_check.py":
    t = re.sub(r"(?s)(\[(?:AXIS_Z|JOINT_2)\].*?\nMAX_LIMIT = )[-\d.]+", r"\g<1>1.0", t)
if metric == "1":       # the same machine, in millimetres
    t = t.replace("LINEAR_UNITS = inch", "LINEAR_UNITS = mm")
    t = re.sub(r"(?m)^((?:MIN|MAX)_LIMIT|MAX_(?:LINEAR_)?VELOCITY|MAX_(?:LINEAR_)?ACCELERATION|DEFAULT_LINEAR_VELOCITY|(?:MIN_)?FERROR) = ([-\d.]+)$", lambda q: f"{q[1]} = {float(q[2]) * 25.4:g}", t)
open(ini, "w").write(t)
PY
export PROBE_CHECK_RESULT=$T/result PROBE_CHECK_LOG=$T/service.txt PROBE_CHECK_TESTS="$*" PROBE_CHECK_METRIC=$METRIC DP_WEB_LOGIN=$T/login.json LCNC_EXTRA_MODULES=$T/mods
timeout "${PROBE_CHECK_TIME:-900}" env -u DISPLAY -u WAYLAND_DISPLAY bash "$REPO/linuxcnc/get-linuxcnc/lcnc-env.sh" env HOME="$T/home" linuxcnc -r "$D/practice-machine.ini" >"$T/log" 2>&1
rc=$?
grep -E '^  (ok|FAIL)|^    > |^(probe|setter|tight) check' "$T/log"
result=$(cat "$T/result" 2>/dev/null || echo "FAIL (no result)")
if [[ $result != PASS ]]; then echo "--- LinuxCNC (exit $rc), last lines:"; grep -vE '^  (ok|FAIL)|^    > ' "$T/log" | tail -"${PROBE_CHECK_TAIL:-40}"; fi
echo "run-probe-check: $result"
[[ $result == PASS ]]
