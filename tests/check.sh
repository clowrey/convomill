#!/usr/bin/env bash
# check.sh - the tests for the web console and the translator, with no windows.
#
# Usage, in WSL from the repository:
#   bash tests/check.sh           # everything below; several minutes
#   bash tests/check.sh --quick   # skip the end-to-end run (every examples/programs/*.dp through LinuxCNC)
#
# Runs:
#   python      tests/python_tests.py: the service, the planner's Python, the translator
#   page        node --test: the page, the planner, the 3D view, each in its own folder under tests/
#   privacy     for-developers/privacy_check.py: nothing private or from the old control in the repository
#   e2e         tests/run_e2e.sh: every examples/programs/*.dp through LinuxCNC's own interpreter
#
# The display is switched off (DISPLAY and WAYLAND_DISPLAY unset) for everything but --gtk, so
# no test can open a window.
set -uo pipefail

HERE=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)
REPO=$(dirname "$HERE")
NODE=${NODE:-$HOME/opt/node/bin/node}
[[ -x $NODE ]] || NODE=$(command -v node || true)
export NODE      # the service's tests run the page's code with it too
QUICK=0
for a in "$@"; do
  case $a in
    --quick) QUICK=1 ;;
    -h|--help) sed -n '2,19p' "$0" | sed 's/^# \{0,1\}//'; exit 0 ;;
    *) echo "check.sh: unknown option $a" >&2; exit 2 ;;
  esac
done

cd "$REPO" || exit 2
LCNC=(bash linuxcnc/get-linuxcnc/lcnc-env.sh)
HEADLESS=(env -u DISPLAY -u WAYLAND_DISPLAY)
failed=() skipped=()
LOG=$(mktemp -d)
trap 'rm -rf "$LOG"' EXIT

# step NAME COMMAND...: run it, show the summary line, keep the full output if it fails
step() {
  local name=$1; shift
  local t0=$SECONDS
  printf '%-11s ' "$name"
  if "$@" >"$LOG/$name.txt" 2>&1; then
    echo "ok    $(summary "$LOG/$name.txt")  ($((SECONDS - t0)) s)"
  else
    echo "FAIL  $(summary "$LOG/$name.txt")  ($((SECONDS - t0)) s)"
    failed+=("$name")
    if grep -qE '^(FAIL|ERROR|not ok|✖)' "$LOG/$name.txt"; then
      sed -n '/^\(FAIL\|ERROR\|not ok\|✖\)/,+25p' "$LOG/$name.txt" | head -60 | sed 's/^/    /'
    else      # it did not get as far as a test: its last words say why
      tail -15 "$LOG/$name.txt" | sed 's/^/    /'
    fi
  fi
}

# skip NAME WHY: a part that can't run on this computer
skip() { printf '%-11s skipped: %s\n' "$1" "$2"; skipped+=("$1"); }

# the line that counts tests: unittest "Ran N tests", node "# pass N", e2e "e2e: N passed"
summary() {
  local ran res
  ran=$(grep -E '^Ran [0-9]+ tests?' "$1" | tail -1)
  res=$(grep -E '^(OK|FAILED)' "$1" | tail -1)
  if [[ -n $ran ]]; then echo "$ran, $res"; return; fi
  if grep -qE '^ℹ pass' "$1"; then
    echo "$(grep -E '^ℹ pass' "$1" | tail -1 | sed 's/ℹ pass //') passed, $(grep -E '^ℹ fail' "$1" | tail -1 | sed 's/ℹ fail //') failed"
    return
  fi
  grep -E '^(e2e|privacy_check):' "$1" | tail -1
}

# what these need, asked once
"${LCNC[@]}" true 2>"$LOG/lcnc.txt" && NO_LCNC="" || NO_LCNC=$(tail -1 "$LOG/lcnc.txt")
[[ -n $NO_LCNC ]] || python3 -c 'import requests' 2>/dev/null || NO_LCNC="no python3-requests, which the assistant's tests need: sudo apt install python3-requests"
NO_NODE=""
[[ -n $NODE && -x $NODE ]] || NO_NODE="no Node.js (put node on the PATH, or give NODE=/path/to/node)"

if [[ -n $NO_LCNC || -n $NO_NODE ]]; then skip python "${NO_LCNC:-$NO_NODE}"      # (these need neither)
step translator "${HEADLESS[@]}" python3 tests/python_tests.py =test_translator; else
step python "${HEADLESS[@]}" "${LCNC[@]}" python3 tests/python_tests.py
fi
if [[ -n $NO_NODE ]]; then skip page "$NO_NODE"; else
mapfile -t PAGE < <(find tests add-ons \( -name 'test_*.mjs' -o -name '*.test.mjs' \) 2>/dev/null | sort)
step page "${HEADLESS[@]}" "$NODE" --test "${PAGE[@]}"
fi
step privacy "${HEADLESS[@]}" python3 for-developers/privacy_check.py
if (( QUICK )); then
  echo "e2e         skipped (--quick)"
elif [[ $NO_LCNC == lcnc-env* ]]; then
  skip e2e "$NO_LCNC"
else
  step e2e "${HEADLESS[@]}" bash tests/run_e2e.sh
fi

if (( ${#failed[@]} )); then
  echo "check.sh: FAILED: ${failed[*]}"
  exit 1
fi
if (( ${#skipped[@]} )); then
  echo "check.sh: passed, without: ${skipped[*]} (skipped, see above)"
  exit 0
fi
echo "check.sh: all passed"
