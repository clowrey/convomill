#!/usr/bin/env bash
# run-foreign-check.sh - the console beside somebody else's LinuxCNC: a pretend mill that counts in mm, with machine Z 0 at the table, a tool table of its own, a spindle
# that turns no faster than its INI says, and a window of its own that asks for the tool. foreign_check.py starts it all and presses the buttons of the page. No window.
#
# Usage (WSL/Linux):  bash tests/linuxcnc/run-foreign-check.sh [--inch] [NAME OF A TEST ...]
#
# Like run-air-check.sh it runs in process, shared-memory and /tmp namespaces of its own: another LinuxCNC on this computer is not touched.
# FOREIGN_INI: lines for the INI, "SECTION|NAME = VALUE", one for each line. FOREIGN_NO: a name whose lines go out of it (HOME_SEQUENCE, with the test no_sequence). FOREIGN_PY: another script in the place of the screen.
# FOREIGN_SUB: a subroutine own_change.ngc for it, as printf writes it (own_change needs one: 'o<own_change> sub\nM6\nG21\nG43.1 Z90\nG20\no<own_change> endsub [1]\nM2\n').
# FOREIGN_SUB: a subroutine own_change.ngc for it, as printf writes it (own_change needs one: 'o<own_change> sub\nM6\nG21\nG43.1 Z90\nG20\no<own_change> endsub [1]\nM2\n').
set -uo pipefail
HERE=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)
REPO=$(cd "$HERE/../.." && pwd)
if [[ ${1:-} != --inside ]]; then
  exec unshare --user --map-current-user --keep-caps --ipc --pid --fork --kill-child --mount --mount-proc \
    bash -c 'mount -t tmpfs tmpfs /tmp && exec setpriv --ambient-caps=-all --inh-caps=-all bash "$@"' foreign-check "$HERE/run-foreign-check.sh" --inside "$@"
fi
shift
METRIC=1
if [[ ${1:-} == --inch ]]; then METRIC=0; shift; fi
T=$(mktemp -d)
trap 'rm -rf "${T:?}"' EXIT
D=$T/mill
mkdir -p "$D" "$T/home" "$T/nc_files"
printf '#!/bin/sh\nexec python3 "%s" "$@"\n' "${FOREIGN_PY:-$HERE/foreign_check.py}" >"$T/display.sh"
chmod +x "$T/display.sh"
cp "$HERE/own_window.py" "$D/"
if [[ -n ${FOREIGN_SUB:-} ]]; then printf "%b" "$FOREIGN_SUB" > "$T/nc_files/own_change.ngc"; fi
python3 -I - "$REPO" "$D" "$T/display.sh" "$METRIC" <<'PY' || exit 2
import os, re, sys
repo, d, display, metric = sys.argv[1:]
k = 25.4 if metric == "1" else 1.0
t = open(f"{repo}/linuxcnc/practice-machine/practice-machine.ini").read()
def line(section, name, value):
    global t
    head = re.search(rf"(?m)^\[{section}\]$", t)
    if not head:
        t += f"\n[{section}]\n"
        head = re.search(rf"(?m)^\[{section}\]$", t)
    end = re.search(r"(?m)^\[", t[head.end():])
    body = t[head.end():head.end() + end.start()] if end else t[head.end():]
    new, n = re.subn(rf"(?m)^{name} = .*$", lambda _m: f"{name} = {value}", body)
    t = t[:head.end()] + (new if n else f"\n{name} = {value}" + body) + t[head.end() + len(body):]
line("EMC", "MACHINE", "Somebody's mill")
line("DISPLAY", "DISPLAY", display)
line("DISPLAY", "PROGRAM_PREFIX", f"{d}/../nc_files")
line("RS274NGC", "SUBROUTINE_PATH", f"{repo}/linuxcnc/subroutines")
line("RS274NGC", "PARAMETER_FILE", "mill.var")
t = re.sub(r"(?m)^(USER_M_PATH|EMBED_TAB|NGCGUI|MOTOR_HP|LOW_GEAR).*\n", "", t)
t = t.replace("HALFILE = LIB:axis_manualtoolchange.hal", "HALFILE = window.hal")
line("TRAJ", "LINEAR_UNITS", "mm" if metric == "1" else "inch")
t = re.sub(r"(?m)^((?:MIN|MAX)_LIMIT|MAX_(?:LINEAR_)?VELOCITY|MAX_(?:LINEAR_)?ACCELERATION|DEFAULT_LINEAR_VELOCITY|(?:MIN_)?FERROR) = ([-\d.]+)$", lambda q: f"{q[1]} = {float(q[2]) * k:g}", t)
# X and Y from the left front corner, Z from the table up: homed at the top, where 0 is the table
for j, (a, top) in enumerate((("X", 16), ("Y", 8), ("Z", 16))):
    for s in (f"AXIS_{a}", f"JOINT_{j}"):
        line(s, "MIN_LIMIT", f"{0:g}"), line(s, "MAX_LIMIT", f"{top * k:g}")
    home = top - 0.4 if a == "Z" else 0.4
    line(f"JOINT_{j}", "HOME", f"{home * k:g}"), line(f"JOINT_{j}", "HOME_OFFSET", f"{home * k:g}")
line("SPINDLE_0", "MAX_FORWARD_VELOCITY", "2000")
for q in os.environ.get("FOREIGN_INI", "").splitlines():
    if "|" in q:
        s, v = q.split("|", 1)
        line(s, *[w.strip() for w in v.split("=", 1)])
if os.environ.get("FOREIGN_NO"):
    t = re.sub(rf"(?m)^{os.environ['FOREIGN_NO']}\s*=.*\n", "", t)
open(f"{d}/mill.ini", "w").write(t)
h = open(f"{repo}/linuxcnc/practice-machine/practice-machine.hal").read()
h = re.sub(r"(?m)^(loadusr.*pretend|net .*pretend|net \w+-pos => pretend).*\n", "", h)
open(f"{d}/practice-machine.hal", "w").write(h)
open(f"{d}/window.hal", "w").write("""loadusr -Wn own-window python3 own_window.py
net tool-change       iocontrol.0.tool-change      => own-window.change
net tool-changed      iocontrol.0.tool-changed     <= own-window.changed
net tool-prep-number  iocontrol.0.tool-prep-number => own-window.number
loadrt sampler depth=60000 cfg=fff
addf sampler.0 servo-thread
net x-pos => sampler.0.pin.0
net y-pos => sampler.0.pin.1
net z-pos => sampler.0.pin.2
""")
u = (lambda v: f"{v * k:g}")
open(f"{d}/tool.tbl", "w").write(f"""T1 P1 D{u(0.25)} Z{u(3.0)} ;1/4 end mill, 2 flute, carbide
T2 P2 D{u(0.5)} Z{u(3.5)} ;1/2 end mill, 4 flute, HSS
T3 P3 D{u(0.201)} Z{u(4.0)} ;#7 drill
T4 P4 D{u(0.5)} Z{u(2.5)} ;1/2 spot drill 90 degree
T5 P5 D{u(0.236)} Z{u(5.0)} ;touch probe
T6 P6 D{u(0.375)} Z0 ;3/8 end mill, 4 flute, carbide
T7 P7 D{u(0.125)} Z0 ;1/8 end mill, 2 flute, carbide
""")
PY
export AIR_CHECK_RESULT=$T/result AIR_CHECK_LOG=$T/service.txt AIR_CHECK_TESTS="$*" AIR_CHECK_METRIC=$METRIC DP_WEB_LOGIN=$T/login.json CONVOMILL_DATA=$T/data
timeout "${FOREIGN_TIME:-600}" env -u DISPLAY -u WAYLAND_DISPLAY bash "$REPO/linuxcnc/get-linuxcnc/lcnc-env.sh" env HOME="$T/home" linuxcnc -r "$D/mill.ini" >"$T/log" 2>&1
rc=$?
grep -E '^  (ok|FAIL)|^    > |^    page: |^foreign check' "$T/log"
result=$(cat "$T/result" 2>/dev/null || echo "FAIL (no result)")
if [[ $result != PASS ]]; then echo "--- LinuxCNC (exit $rc), last lines:"; grep -vE '^  (ok|FAIL)|^    > ' "$T/log" | tail -40; fi
echo "run-foreign-check: $result"
[[ $result == PASS ]]
