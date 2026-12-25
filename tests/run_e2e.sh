#!/usr/bin/env bash
# run_e2e.sh - end-to-end check: translate every program (*.dp in examples/programs and tests/programs) with translator/dp2ngc.py
# and run the G-code through LinuxCNC 2.9.4's own interpreter (linuxcnc/get-linuxcnc/rs274.sh).
#
# Usage (in WSL or any Linux with linuxcnc/get-linuxcnc/setup-rs274.sh done):
#   tests/run_e2e.sh [--keep DIR] [PROGRAM.dp ...]
# From Windows:
#   wsl -d Ubuntu -e bash tests/run_e2e.sh      (in the repository folder)
#
# Per program: PASS (translated, interpreter ran to M2/M30 without an error), FAIL (translator or
# interpreter error, with the message), SKIP (it calls an linuxcnc/subroutines/ subroutine that does not exist
# yet). Programs named *metric* are translated with --units mm; PROGRAM.args, if present, holds
# more dp2ngc options for PROGRAM.dp. --keep DIR keeps the .ngc, canon output and messages.
# Exit status 0 when nothing failed.
set -u
HERE=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)
REPO=$(dirname "$HERE")
PY=${PYTHON:-python3}
KEEP=""
progs=()
while [[ $# -gt 0 ]]; do
  case $1 in
    --keep) KEEP=$2; shift 2 ;;
    -h|--help) awk 'NR > 1 && /^#/ { sub(/^# ?/, ""); print; next } NR > 1 { exit }' "$0"; exit 0 ;;
    *) progs+=("$1"); shift ;;
  esac
done
[[ ${#progs[@]} -gt 0 ]] || progs=("$REPO"/examples/programs/*.dp "$HERE"/programs/*/*.dp)

if [[ -n $KEEP ]]; then mkdir -p "$KEEP"; T=$(cd "$KEEP" && pwd); else T=$(mktemp -d); trap 'rm -rf "$T"' EXIT; fi
pass=0 fail=0 skip=0
for f in "${progs[@]}"; do
  name=$(basename "$f" .dp)
  opts=(--no-progress)
  [[ $name == *metric* ]] && opts+=(--units mm)
  if [[ -f ${f%.dp}.args ]]; then read -r -a more <"${f%.dp}.args"; opts+=("${more[@]}"); fi
  if ! "$PY" "$REPO/translator/dp2ngc.py" "${opts[@]}" "$f" >"$T/$name.ngc" 2>"$T/$name.translate.txt"; then
    echo "FAIL  $name: translator: $(grep -v '^FILTER_PROGRESS' "$T/$name.translate.txt" | head -1)"
    fail=$((fail + 1)); continue
  fi
  missing=""
  for s in $(grep -o 'o<dp_[a-z_]*>' "$T/$name.ngc" | sort -u | sed 's/^o<\(.*\)>$/\1/'); do
    [[ -f $REPO/linuxcnc/subroutines/$s.ngc ]] || missing+=" $s"
  done
  if [[ -n $missing ]]; then
    echo "SKIP  $name: needs linuxcnc/subroutines/ subroutine(s):$missing"
    skip=$((skip + 1)); continue
  fi
  # a program for tools beyond the small table that rs274.sh makes up: the simulator's
  shop=()
  if grep -qE '^T(3[3-9]|[4-9][0-9]|[0-9]{3,}) M6' "$T/$name.ngc"; then shop=(--tools "$REPO/linuxcnc/practice-machine/tool.tbl"); fi
  bash "$REPO/linuxcnc/get-linuxcnc/rs274.sh" "$T/$name.ngc" ${shop[@]+"${shop[@]}"} >"$T/$name.canon" 2>"$T/$name.rs274.txt"
  rc=$?
  if [[ $rc -eq 0 ]] && grep -q 'PROGRAM_END()' "$T/$name.canon"; then
    echo "PASS  $name: $(grep -c '^ *[0-9]* N' "$T/$name.canon") canon lines"
    pass=$((pass + 1))
  else
    echo "FAIL  $name: rs274 exit $rc: $(head -2 "$T/$name.rs274.txt" | tr '\n' '|')"
    fail=$((fail + 1))
  fi
done
echo "e2e: $pass passed, $fail failed, $skip skipped"
[[ $fail -eq 0 ]]
