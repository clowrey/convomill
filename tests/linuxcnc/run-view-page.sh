#!/usr/bin/env bash
# run-view-page.sh - the big view for while it cuts, and photos of the clamped part, on the console's whole page (run_view_page.mjs) against the pretended machine and a service of its own.
# No browser, no LinuxCNC; everything that is written goes to a folder that is thrown away.
# Usage:  bash tests/linuxcnc/run-view-page.sh [PORT]          NODE: which node (default: the one on the path)   ONLY: page | phone | look
set -uo pipefail
HERE=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)
REPO=$(cd "$HERE/../.." && pwd)
PORT=${1:-8793}
bad=0
for as in ${ONLY:-page phone look}; do
  T=$(mktemp -d)
  mkdir -p "$T/r/linuxcnc/practice-machine" "$T/r/examples/programs" "$T/home"
  for d in linuxcnc/subroutines translator; do ln -s "$REPO/$d" "$T/r/$d"; done
  for d in ngcgui mfiles convomill-toolchange.hal; do ln -s "$REPO/linuxcnc/$d" "$T/r/linuxcnc/$d"; done
  cp "$REPO"/linuxcnc/practice-machine/{practice-machine.ini,practice-machine.hal,tool.tbl} "$T/r/linuxcnc/practice-machine/"
  cp "$REPO"/examples/programs/bearing_seal_housing* "$T/r/examples/programs/"
  # short, so that all of it is seen: two tools, and a stop in between
  { printf 'G17 G40 G80 G90 G94\nG20\n(T5 0.500 END MILL)\nT5 M6 G43 H5\nS2000 M3\n(FACE)\nG0 X0 Y0\nG0 Z0.1\nG1 Z-0.1 F60\n'; for i in 1 2 3 4 5 6; do printf 'G1 X3 F90\nG1 X0\n'; done
    printf 'G0 Z1\n(CLEAN THE CHIPS AWAY)\nM0\nS2000 M3\n(SLOT)\nG0 Z0.1\nG1 Z-0.2 F60\nG1 Y2 F90\nG1 Y0\nG0 Z1\n(T2 0.250 END MILL)\nT2 M6 G43 H2\nS3000 M3\n(POCKET)\nG0 X1 Y1\nG0 Z0.1\nG1 Z-0.3 F60\n'
    for i in 1 2 3; do printf 'G1 X2 F90\nG1 Y1.5\nG1 X1\nG1 Y1\n'; done; printf 'G0 Z1\nM30\n'; } >"$T/r/examples/programs/quick.ngc"
  export HOME=$T/home DP_WEB_LOGIN=$T/login.json DP_WEB_DEMO_TOOLS=$T/r/linuxcnc/practice-machine/tool.tbl
  WORD=$(head -c 12 /dev/urandom | od -An -tx1 | tr -d ' \n')
  [[ $as == look ]] && printf '%s\n%s\n' "$WORD" "$WORD" | python3 "$REPO/server/server.py" --set-password >"$T/set.txt" 2>&1
  python3 "$REPO/server/server.py" --demo -ini "$T/r/linuxcnc/practice-machine/practice-machine.ini" --port "$PORT" >"$T/service.txt" 2>&1 &
  SERVICE=$!
  trap 'kill $SERVICE 2>/dev/null; rm -rf "${T:?}"' EXIT
  for _ in $(seq 60); do grep -q "http://" "$T/service.txt" && break; sleep 0.2; done
  RUN_COOKIE=
  if [[ $as == look ]]; then
    RUN_COOKIE=$(printf '{"action":"login","password":"%s"}' "$WORD" | curl -s -o /dev/null -D - -H 'Content-Type: application/json' --data-binary @- "http://127.0.0.1:$PORT/api/login" | tr -d '\r' | sed -n 's/^Set-Cookie: \([^;]*\).*/\1/Ip')
  fi
  VIEW_AS=$as VIEW_PROGRAM=${VIEW_PROGRAM:-quick.ngc} RUN_COOKIE=$RUN_COOKIE timeout 100 "${NODE:-node}" "$HERE/run_view_page.mjs" "$REPO" "$PORT"
  rc=$?
  if ((rc)); then bad=1; echo "--- the service:"; tail -15 "$T/service.txt"; [[ -f $T/set.txt ]] && cat "$T/set.txt"; fi
  echo "run-view-page, $as: $([[ $rc == 0 ]] && echo PASS || echo FAIL)"
  kill $SERVICE 2>/dev/null; wait $SERVICE 2>/dev/null; rm -rf "${T:?}"; trap - EXIT
  PORT=$((PORT + 1))
done
exit $bad
