#!/usr/bin/env bash
# run-whole-page.sh - the console's whole page with a part that has to be cut from several sides (whole_page.mjs), against the pretended machine and a service of its own. No browser, no LinuxCNC; everything
# that is written goes to a folder that is thrown away.
# Usage:  bash tests/linuxcnc/run-whole-page.sh [PORT]          NODE: which node (default: the one on the path). WHOLE_PAGE: another page script beside this one (jaws_page.mjs)
set -uo pipefail
HERE=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)
REPO=$(cd "$HERE/../.." && pwd)
PORT=${1:-8791}
T=$(mktemp -d)
mkdir -p "$T/r/linuxcnc/practice-machine" "$T/r/examples/programs" "$T/home"
for d in linuxcnc/subroutines translator; do ln -s "$REPO/$d" "$T/r/$d"; done
for d in ngcgui mfiles convomill-toolchange.hal; do ln -s "$REPO/linuxcnc/$d" "$T/r/linuxcnc/$d"; done
cp "$REPO"/linuxcnc/practice-machine/{practice-machine.ini,practice-machine.hal,tool.tbl} "$T/r/linuxcnc/practice-machine/"
for f in drill_gauge compass_rose PLATE6X4 sensor_mount; do find "$REPO/examples/programs" "$REPO/tests/programs" -name "$f*" -exec cp {} "$T/r/examples/programs/" \;; done
export HOME=$T/home DP_WEB_LOGIN=$T/login.json DP_WEB_DEMO_TOOLS=$T/r/linuxcnc/practice-machine/tool.tbl
python3 "$REPO/server/server.py" --demo -ini "$T/r/linuxcnc/practice-machine/practice-machine.ini" --port "$PORT" >"$T/service.txt" 2>&1 &
SERVICE=$!
trap 'kill $SERVICE 2>/dev/null; rm -rf "${T:?}"' EXIT
for _ in $(seq 60); do grep -q "http://" "$T/service.txt" && break; sleep 0.2; done
timeout "${WHOLE_TIME:-110}" "${NODE:-node}" "$HERE/${WHOLE_PAGE:-whole_page.mjs}" "$REPO" "$PORT"
rc=$?
if ((rc)); then echo "--- the service:"; tail -15 "$T/service.txt"; ls "$T/r/examples/programs"; fi
echo "run-whole-page: $([[ $rc == 0 ]] && echo PASS || echo FAIL)"
exit $rc
