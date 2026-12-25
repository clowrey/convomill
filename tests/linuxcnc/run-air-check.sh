#!/usr/bin/env bash
# run-air-check.sh - "Run it in the air first" on LinuxCNC's own motion: the simulated mill and the console's service;
# air_check.py starts programs as the page does, reads every place the machine goes to from LinuxCNC itself, and breaks
# the runs off in every way there is. No window.
#
# Usage (WSL/Linux):  bash tests/linuxcnc/run-air-check.sh [--metric] [NAME OF A TEST ...]
#                     bash tests/linuxcnc/run-air-check.sh --seeded       LinuxCNC comes up as after a power cut in the middle of such a run
#
# Like run-probe-check.sh it runs in process, shared-memory and /tmp namespaces of its own: another LinuxCNC on this computer
# is not touched. AIR_CHECK_PORT: the service's port (default: a free one). AIR_CHECK_PY: another script in the place of the screen.
# AIR_CHECK_QUICK: how many times as fast the mill is, for a long program (jaws_check.py; the program's own feeds are that script's matter).
# AIR_CHECK_HASTE: how many times as fast LinuxCNC's own clock goes (quick_clock.c): feeds and accelerations stay those of the mill, in its own seconds.
# AIR_CHECK_ACCEL: how fast the mill speeds up, inches a second each second. AIR_CHECK_HAL: another file in the place of the sampler's.
set -uo pipefail
HERE=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)
REPO=$(cd "$HERE/../.." && pwd)
if [[ ${1:-} != --inside ]]; then
  exec unshare --user --map-current-user --keep-caps --ipc --pid --fork --kill-child --mount --mount-proc \
    bash -c 'mount -t tmpfs tmpfs /tmp && exec setpriv --ambient-caps=-all --inh-caps=-all bash "$@"' air-check "$HERE/run-air-check.sh" --inside "$@"
fi
shift
METRIC=0
if [[ ${1:-} == --metric ]]; then METRIC=1; shift; fi
SEEDED=0
if [[ ${1:-} == --seeded ]]; then SEEDED=1; shift; fi

T=$(mktemp -d)
trap 'rm -rf "${T:?}"' EXIT
mkdir -p "$T/r/linuxcnc/practice-machine" "$T/r/examples/programs" "$T/home"
for d in linuxcnc/subroutines translator; do ln -s "$REPO/$d" "$T/r/$d"; done
for d in ngcgui mfiles convomill-toolchange.hal; do ln -s "$REPO/linuxcnc/$d" "$T/r/linuxcnc/$d"; done
D=$T/r/linuxcnc/practice-machine
cp "$REPO"/linuxcnc/practice-machine/{practice-machine.ini,practice-machine.hal,pretend_probe.py,tool.tbl} "$D/"
if ((SEEDED)); then printf '5210\t1.000000\n5211\t0.000000\n5212\t0.000000\n5213\t1.200000\n5220\t1.000000\n' >"$D/convomill-sim.var"; fi
cat >"$D/air-check.hal" <<'HAL'
loadrt sampler depth=60000 cfg=fff
addf sampler.0 servo-thread
net x-pos => sampler.0.pin.0
net y-pos => sampler.0.pin.1
net z-pos => sampler.0.pin.2
HAL
if [[ -n ${AIR_CHECK_HAL:-} ]]; then cp "$AIR_CHECK_HAL" "$D/air-check.hal"; fi
printf '#!/bin/sh\nexec python3 "%s" "$@"\n' "${AIR_CHECK_PY:-$HERE/air_check.py}" >"$T/display.sh"
chmod +x "$T/display.sh"
python3 -I - "$D/practice-machine.ini" "$T/display.sh" "$METRIC" "${AIR_CHECK_QUICK:-1}" "${AIR_CHECK_ACCEL:-0}" "${AIR_CHECK_HASTE:-1}" <<'PY' || exit 2
import re, sys
ini, display, metric, quick, accel, haste = sys.argv[1:]
t = open(ini).read()
t, n = re.subn(r"(?m)^DISPLAY = .*$", f"DISPLAY = {display}", t)
t, m = re.subn(r"(?m)^HALFILE = LIB:axis_manualtoolchange\.hal$", "HALFILE = ../convomill-toolchange.hal\nHALFILE = air-check.hal", t)
if (n, m) != (1, 1):
    sys.exit(f"practice-machine.ini is not as expected ({n}, {m})")
if float(haste) > 1:        # (how long a command to the motion may take is counted by the quick clock, too: on a busy computer it would give up, and the run ends in the middle)
    t = t.replace("COMM_TIMEOUT = 1.0", f"COMM_TIMEOUT = {float(haste) * 5}")
if float(accel) > 0:
    t = re.sub(r"(?m)^(MAX_(?:LINEAR_)?ACCELERATION) = .*$", lambda q: f"{q[1]} = {accel}", t)
if metric == "1":       # the same machine, in millimetres
    t = t.replace("LINEAR_UNITS = inch", "LINEAR_UNITS = mm")
    t = re.sub(r"(?m)^((?:MIN|MAX)_LIMIT|MAX_(?:LINEAR_)?VELOCITY|MAX_(?:LINEAR_)?ACCELERATION|DEFAULT_LINEAR_VELOCITY|(?:MIN_)?FERROR) = ([-\d.]+)$", lambda q: f"{q[1]} = {float(q[2]) * 25.4:g}", t)
    table = ini.replace("practice-machine.ini", "tool.tbl")
    rows = re.sub(r"(?m)(?<= D)([\d.]+)", lambda q: f"{float(q[1]) * 25.4:g}", open(table).read())
    open(table, "w").write(rows)
quick = float(quick or 1)
if quick > 1:           # everything so many times as fast, along the same ways
    t = re.sub(r"(?m)^(MAX_(?:LINEAR_)?VELOCITY|DEFAULT_LINEAR_VELOCITY|(?:MIN_)?FERROR|MAX_(?:LINEAR_)?ACCELERATION) = ([-\d.]+)$", lambda q: f"{q[1]} = {float(q[2]) * quick ** (2 if 'ACC' in q[1] else 1):g}", t)
open(ini, "w").write(t)
PY
# (no login file, zeros, lengths or marks of this computer: all of them are looked for in this home folder)
export AIR_CHECK_RESULT=$T/result AIR_CHECK_LOG=$T/service.txt AIR_CHECK_TESTS="$*" AIR_CHECK_METRIC=$METRIC AIR_CHECK_SEEDED=$SEEDED DP_WEB_LOGIN=$T/login.json
FASTER=()
if [[ ${AIR_CHECK_HASTE:-1} != 1 ]]; then
  cc -O2 -shared -fPIC -o "$T/quick_clock.so" "$HERE/quick_clock.c" -ldl || exit 2
  FASTER=(QUICK_CLOCK="$AIR_CHECK_HASTE" LD_PRELOAD="$T/quick_clock.so")
fi
timeout "${AIR_CHECK_TIME:-900}" env -u DISPLAY -u WAYLAND_DISPLAY bash "$REPO/linuxcnc/get-linuxcnc/lcnc-env.sh" env HOME="$T/home" "${FASTER[@]}" linuxcnc -r "$D/practice-machine.ini" >"$T/log" 2>&1
rc=$?
grep -E '^  (ok|FAIL)|^    > |^air check' "$T/log"
result=$(cat "$T/result" 2>/dev/null || echo "FAIL (no result)")
if [[ $result != PASS ]]; then echo "--- LinuxCNC (exit $rc), last lines:"; grep -vE '^  (ok|FAIL)|^    > ' "$T/log" | tail -"${AIR_CHECK_TAIL:-40}"; fi
echo "run-air-check: $result"
[[ $result == PASS ]]
