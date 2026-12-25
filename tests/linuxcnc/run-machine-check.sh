#!/usr/bin/env bash
# run-machine-check.sh - "Check the machine" on LinuxCNC's own motion: the simulated mill with known faults between its motors and its
# tables (machine_faults.comp) and the console's service; machine_check.py is the operator, who holds the button and reads the dials.
# What the console then proposes is written into this run's own copy of the INI, as the operator would, and everything is measured once
# more: the faults have to be gone. No window.
#
# Usage (WSL/Linux):  bash tests/linuxcnc/run-machine-check.sh [--metric] [NAME OF A TEST ...]      (names: once only, nothing is written)
#
# It runs in process and shared-memory namespaces of its own, as run-probe-check.sh does: another LinuxCNC on this computer is not touched.
set -uo pipefail
HERE=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)
REPO=$(cd "$HERE/../.." && pwd)
if [[ ${1:-} != --inside ]]; then
  exec unshare --user --map-current-user --keep-caps --ipc --pid --fork --kill-child --mount --mount-proc \
    bash -c 'mount -t tmpfs tmpfs /tmp && exec setpriv --ambient-caps=-all --inh-caps=-all bash "$@"' machine-check "$HERE/run-machine-check.sh" --inside "$@"
fi
shift
METRIC=0
if [[ ${1:-} == --metric ]]; then METRIC=1; shift; fi

T=$(mktemp -d)
trap 'rm -rf "${T:?}"' EXIT
mkdir -p "$T/mods" "$T/r/linuxcnc/practice-machine" "$T/r/examples/programs" "$T/home"
cp "$HERE/machine_faults.comp" "$T/mods/"
( cd "$T/mods" && bash "$REPO/linuxcnc/get-linuxcnc/lcnc-env.sh" halcompile --compile machine_faults.comp ) >"$T/comp.txt" 2>&1
[[ -f $T/mods/machine_faults.so ]] || { cat "$T/comp.txt"; echo "machine_faults.comp did not compile"; exit 2; }
for d in linuxcnc/subroutines translator; do ln -s "$REPO/$d" "$T/r/$d"; done
for d in ngcgui mfiles convomill-toolchange.hal; do ln -s "$REPO/linuxcnc/$d" "$T/r/linuxcnc/$d"; done
D=$T/r/linuxcnc/practice-machine
cp "$REPO"/linuxcnc/practice-machine/{practice-machine.ini,practice-machine.hal,pretend_probe.py,tool.tbl} "$D/"
K=1; [[ $METRIC == 1 ]] && K=25.4
# the faults: X goes 0.3 % too far and loses 0.004, Y 0.2 % too short and loses 0.0025, Y leans to the left by 0.002 in a foot
cat >"$D/machine-faults.hal" <<HAL
loadrt machine_faults
addf machine-faults.0 servo-thread
net x-pos => machine-faults.0.x
net y-pos => machine-faults.0.y
net z-pos => machine-faults.0.z
setp machine-faults.0.per-x [JOINT_0]SCALE
setp machine-faults.0.per-y [JOINT_1]SCALE
setp machine-faults.0.per-z [JOINT_2]SCALE
setp machine-faults.0.real-x 3988.0359
setp machine-faults.0.real-y 4008.0160
setp machine-faults.0.real-z 4000
setp machine-faults.0.lost-x $(awk "BEGIN{print 0.004*$K}")
setp machine-faults.0.lost-y $(awk "BEGIN{print 0.0025*$K}")
setp machine-faults.0.lost-z $(awk "BEGIN{print 0.0015*$K}")
setp machine-faults.0.lean 0.000166667
setp machine-faults.0.tip $(awk "BEGIN{print 0.25*$K}")
unlinkp motion.probe-input
net faults-touch machine-faults.0.touch => motion.probe-input
HAL
printf '#!/bin/sh\nexec python3 "%s" "$@"\n' "$HERE/machine_check.py" >"$T/display.sh"
chmod +x "$T/display.sh"
python3 -I - "$D/practice-machine.ini" "$T/display.sh" "$METRIC" <<'PY' || exit 2
import re, sys
ini, display, metric = sys.argv[1:]
t = open(ini).read()
t, n = re.subn(r"(?m)^DISPLAY = .*$", f"DISPLAY = {display}", t)
t, m = re.subn(r"(?m)^HALFILE = LIB:axis_manualtoolchange\.hal$", "HALFILE = ../convomill-toolchange.hal\nHALFILE = machine-faults.hal", t)
t, j = re.subn(r"(?m)^(\[JOINT_\d\])$", r"\1\nSCALE = 4000", t)
if (n, m, j) != (1, 1, 3):
    sys.exit(f"practice-machine.ini is not as expected ({n}, {m}, {j})")
if metric == "1":       # the same machine, in millimetres
    t = t.replace("LINEAR_UNITS = inch", "LINEAR_UNITS = mm")
    t = re.sub(r"(?m)^((?:MIN|MAX)_LIMIT|MAX_(?:LINEAR_)?VELOCITY|MAX_(?:LINEAR_)?ACCELERATION|DEFAULT_LINEAR_VELOCITY|(?:MIN_)?FERROR) = ([-\d.]+)$", lambda q: f"{q[1]} = {float(q[2]) * 25.4:g}", t)
open(ini, "w").write(t)
PY
once() {
  export PROBE_CHECK_RESULT=$T/result$1 PROBE_CHECK_LOG=$T/service$1.txt PROBE_CHECK_TESTS="${*:2}" PROBE_CHECK_METRIC=$METRIC MACHINE_CHECK_CHANGE=$T/change.json MACHINE_CHECK_ROUND=$1 DP_WEB_LOGIN=$T/login.json LCNC_EXTRA_MODULES=$T/mods
  timeout "${PROBE_CHECK_TIME:-1800}" env -u DISPLAY -u WAYLAND_DISPLAY bash "$REPO/linuxcnc/get-linuxcnc/lcnc-env.sh" env HOME="$T/home" linuxcnc -r "$D/practice-machine.ini" 2>&1 | tee "$T/log$1" | grep --line-buffered -E '^  (ok|FAIL)|^    > |^    page|^machine check'
  local rc=${PIPESTATUS[0]}
  result=$(cat "$T/result$1" 2>/dev/null || echo "FAIL (no result)")
  if [[ $result != PASS ]]; then echo "--- LinuxCNC (exit $rc), last lines:"; grep -vE '^  (ok|FAIL)|^    > ' "$T/log$1" | tail -"${PROBE_CHECK_TAIL:-40}"; fi
  [[ $result == PASS ]]
}
echo "As it was found:"
once 1 "$@" || { echo "run-machine-check: $result"; exit 1; }
if [[ $# == 0 ]]; then
  # the operator writes what was proposed into the file, with LinuxCNC closed
  python3 -I - "$D/practice-machine.ini" "$T/change.json" <<'PY' || exit 2
import json, sys
ini, change = sys.argv[1:]
lines = open(ini).read().splitlines()
for c in json.load(open(change)):
    at = lines.index(c["section"])
    old = next((i for i in range(at + 1, len(lines)) if lines[i].startswith(c["what"] + " =") or lines[i].startswith("[")), len(lines))
    if old < len(lines) and lines[old].startswith(c["what"]):
        lines[old] = f"{c['what']} = {c['new']}"
    else:
        lines.insert(at + 1, f"{c['what']} = {c['new']}")
    print(f"    > {c['section']} {c['what']}: {c['old']} -> {c['new']}")
open(ini, "w").write("\n".join(lines) + "\n")
PY
  echo "With what was proposed in the file:"
  once 2 || { echo "run-machine-check: $result"; exit 1; }
fi
echo "run-machine-check: PASS"
