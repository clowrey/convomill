#!/usr/bin/env bash
# run-calls-check.sh - does the machine call its operator (server/machine/alerts.py)? On LinuxCNC's own motion: the simulated mill and the
# console's service; calls_check.py runs programs with tool changes and stops, ends them in every way, and listens at an address of its own.
#
# Usage (WSL/Linux):  bash tests/linuxcnc/run-calls-check.sh [NAME OF A TEST ...]
#
# It runs in process and shared-memory namespaces of its own and has a /tmp of its own, as run-probe-check.sh does: another LinuxCNC on this
# computer is not touched. No window. CALLS_CHECK_RECORD=FILE: what the console saw of these runs, for tests/test-data/alerts_runs.json
set -uo pipefail
HERE=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)
REPO=$(cd "$HERE/../.." && pwd)
if [[ ${1:-} != --inside ]]; then
  exec unshare --user --map-current-user --keep-caps --ipc --pid --fork --kill-child --mount --mount-proc \
    bash -c 'mount -t tmpfs tmpfs /tmp && exec setpriv --ambient-caps=-all --inh-caps=-all bash "$@"' calls-check "$HERE/run-calls-check.sh" --inside "$@"
fi
shift
T=$(mktemp -d)
trap 'rm -rf "${T:?}"' EXIT
mkdir -p "$T/r/linuxcnc/practice-machine" "$T/r/examples/programs" "$T/home"
for d in linuxcnc/subroutines translator; do ln -s "$REPO/$d" "$T/r/$d"; done
for d in ngcgui mfiles convomill-toolchange.hal; do ln -s "$REPO/linuxcnc/$d" "$T/r/linuxcnc/$d"; done
D=$T/r/linuxcnc/practice-machine
cp "$REPO"/linuxcnc/practice-machine/{practice-machine.ini,practice-machine.hal,pretend_probe.py,tool.tbl} "$D/"
printf '#!/bin/sh\nexec python3 "%s" "$@"\n' "$HERE/calls_check.py" >"$T/display.sh"
chmod +x "$T/display.sh"
sed -i -e "s|^DISPLAY = .*|DISPLAY = $T/display.sh|" -e 's|^HALFILE = LIB:axis_manualtoolchange\.hal$|HALFILE = ../convomill-toolchange.hal|' "$D/practice-machine.ini"
grep -q "^HALFILE = ../convomill-toolchange.hal" "$D/practice-machine.ini" || { echo "practice-machine.ini is not as expected"; exit 2; }
export CALLS_CHECK_DIR=$T CALLS_CHECK_TESTS="$*" PROBE_CHECK_LOG=$T/service.txt DP_WEB_LOGIN=$T/login.json
timeout "${CALLS_CHECK_TIME:-900}" env -u DISPLAY -u WAYLAND_DISPLAY bash "$REPO/linuxcnc/get-linuxcnc/lcnc-env.sh" env HOME="$T/home" linuxcnc -r "$D/practice-machine.ini" >"$T/log" 2>&1
rc=$?
grep -E '^  (ok|FAIL)|^    > |^calls check' "$T/log"
result=$(cat "$T/result" 2>/dev/null || echo "FAIL (no result)")
if [[ $result != PASS ]]; then echo "--- LinuxCNC (exit $rc), last lines:"; grep -vE '^  (ok|FAIL)|^    > ' "$T/log" | tail -40; echo "--- the service:"; tail -30 "$T/service.txt"; fi
if [[ -n ${CALLS_CHECK_RECORD:-} && -f $T/runs.json ]]; then cp "$T/runs.json" "$CALLS_CHECK_RECORD"; fi
echo "run-calls-check: $result"
[[ $result == PASS ]]
