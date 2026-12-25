#!/usr/bin/env bash
# rs274.sh - run a G-code program through LinuxCNC 2.9.4's own interpreter (the standalone
# rs274 / "sai" program) and print its canonical-command output (STRAIGHT_FEED, ARC_FEED, ...).
#
# Usage: linuxcnc/get-linuxcnc/rs274.sh PROGRAM.ngc [options]
#   --subpath DIR[:DIR2...]  where `o<name> call` looks for name.ngc (default: <repo>/ngc)
#   --tools FILE             tool table (default: generated 32-tool inch table, see tools/README.md)
#   --var FILE               parameter (.var) file to start from; copied, never changed
#                            (default: empty, so every parameter and work offset is 0)
#   --startup "CODE"         G-code run before the program, like the INI's RS274NGC_STARTUP_CODE
#                            on a real machine (default "G20"; "" for rs274's own default, G21)
#   --timeout SEC            stop the interpreter after SEC seconds (default 60)
#   -h, --help
#
# Canon output goes to stdout (also the part produced before an error). Exit status:
#   0 ok, 1 interpreter error (its message on stderr), 2 usage or setup problem, 124 timeout.
# Needs linuxcnc/get-linuxcnc/setup-rs274.sh to have been run once, or LinuxCNC installed. RS274_PREFIX overrides ~/opt/linuxcnc-2.9.4.
set -uo pipefail

usage() { awk 'NR > 1 && /^#/ { sub(/^# ?/, ""); print; next } NR > 1 { exit }' "$0"; }
die() { echo "rs274.sh: $*" >&2; exit 2; }

SCRIPT_DIR=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)
REPO_DIR=$(cd "$SCRIPT_DIR/../.." && pwd)
PREFIX="${RS274_PREFIX:-$HOME/opt/linuxcnc-2.9.4}"
RS274="$PREFIX/usr/bin/rs274"

# C:\x\y or C:/x/y -> /mnt/c/x/y (so Windows paths work when called through wsl.exe)
winpath() {
  if [[ $1 =~ ^[A-Za-z]:[\\/] ]] && command -v wslpath >/dev/null; then wslpath -u "$1"; else printf '%s\n' "$1"; fi
}

PROGRAM="" SUBPATH="$REPO_DIR/linuxcnc/subroutines" TOOLS="" VARFILE="" STARTUP="G20" TIMEOUT=60
while [[ $# -gt 0 ]]; do
  case $1 in
    --subpath) [[ $# -ge 2 ]] || die "--subpath needs a value"; SUBPATH=$2; shift 2 ;;
    --tools)   [[ $# -ge 2 ]] || die "--tools needs a value";   TOOLS=$(winpath "$2"); shift 2 ;;
    --var)     [[ $# -ge 2 ]] || die "--var needs a value";     VARFILE=$(winpath "$2"); shift 2 ;;
    --startup) [[ $# -ge 2 ]] || die "--startup needs a value"; STARTUP=$2; shift 2 ;;
    --timeout) [[ $# -ge 2 && $2 =~ ^[0-9]+$ ]] || die "--timeout needs a number of seconds"; TIMEOUT=$2; shift 2 ;;
    -h|--help) usage; exit 0 ;;
    --) shift; [[ $# -eq 1 && -z $PROGRAM ]] || die "expected one program after --"; PROGRAM=$(winpath "$1"); shift ;;
    -*) die "unknown option $1 (see --help)" ;;
    *)  [[ -z $PROGRAM ]] || die "only one program, got '$PROGRAM' and '$1'"; PROGRAM=$(winpath "$1"); shift ;;
  esac
done
[[ -n $PROGRAM ]] || { usage >&2; exit 2; }
[[ -f $PROGRAM ]] || die "no such program: $PROGRAM"
[[ -x $RS274 ]] || RS274=$(command -v rs274) || die "rs274 not installed in $PREFIX; run linuxcnc/get-linuxcnc/setup-rs274.sh first"
[[ -z $TOOLS || -f $TOOLS ]] || die "no such tool table: $TOOLS"
[[ -z $VARFILE || -f $VARFILE ]] || die "no such parameter file: $VARFILE"
PROGRAM_ABS="$(cd "$(dirname "$PROGRAM")" && pwd)/$(basename "$PROGRAM")"

# Subroutine directories -> absolute paths (the interpreter takes at most 10). Split on ':',
# but keep a Windows drive letter with its path (C:\x:D:\y -> C:\x, D:\y).
SUBDIRS=()
IFS=':' read -r -a parts <<<"$SUBPATH"
for ((i = 0; i < ${#parts[@]}; i++)); do
  d=${parts[i]}
  if [[ $d =~ ^[A-Za-z]$ && ${parts[i+1]:-} =~ ^[\\/] ]]; then d="$d:${parts[i+1]}"; i=$((i + 1)); fi
  [[ -z $d ]] && continue
  d=$(winpath "$d")
  [[ -d $d ]] || die "subroutine directory not found: $d"
  SUBDIRS+=("$(cd "$d" && pwd)")
done
[[ ${#SUBDIRS[@]} -le 10 ]] || die "LinuxCNC searches at most 10 subroutine directories, got ${#SUBDIRS[@]}"
SUBPATH_ABS=$(IFS=':'; echo "${SUBDIRS[*]}")

TMP=$(mktemp -d "${TMPDIR:-/tmp}/rs274sh.XXXXXX") || die "mktemp failed"
trap 'rm -rf "$TMP"' EXIT

# Tool table. rs274 reads the values as inches, also when the program runs in G21.
if [[ -n $TOOLS ]]; then
  tr -d '\r' <"$TOOLS" >"$TMP/tool.tbl"
else
  # T1-T15: D = (n+1)/16 in (1/8 .. 1 in); T16-T20: D = 0.2, 0.4, 0.6, 0.8, 1.0 in;
  # T21: D = 0.3125 in, the 60-deg single-point thread mill (1/4-18 NPT programs);
  # T22-T32: the simulator's spot drill, drills, taps, thread mill, countersink and ball end mills (linuxcnc/practice-machine/tool.tbl).
  # Length (Z) = 1 + n/10 in. Pocket = tool number.
  diams=(0.125 0.1875 0.25 0.3125 0.375 0.4375 0.5 0.5625 0.625 0.6875 0.75 0.8125 0.875 0.9375 1.0
         0.2 0.4 0.6 0.8 1.0 0.3125
         0.5 0.257 0.201 0.266 0.25 0.18 0.75 0.125 0.25 0.5 0.3125)
  for n in $(seq 1 32); do
    printf 'T%d P%d D%s Z%s ;default rs274.sh tool\n' "$n" "$n" "${diams[n-1]}" \
      "$(awk -v n="$n" 'BEGIN { printf "%.1f", 1 + n / 10 }')"
  done >"$TMP/tool.tbl"
fi

# Parameter file: rs274 rewrites it at exit, so it always lives in the temp dir.
if [[ -n $VARFILE ]]; then tr -d '\r' <"$VARFILE" >"$TMP/rs274.var"; else : >"$TMP/rs274.var"; fi

{
  echo "[RS274NGC]"
  echo "PARAMETER_FILE = $TMP/rs274.var"
  echo "SUBROUTINE_PATH = $SUBPATH_ABS"
} >"$TMP/rs274.ini"

# rs274 ignores RS274NGC_STARTUP_CODE (on a real machine the task process runs it). The
# interpreter's Python plugin calls __init__() once at startup, so run the code from there:
# it then executes before the program's first line, without shifting the program's line numbers.
if [[ -n $STARTUP ]]; then
  mkdir "$TMP/py"
  cat >"$TMP/py/rs274sh_startup.py" <<'PY'
import os, sys
def __init__(self):
    for code in os.environ.get("RS274SH_STARTUP", "").splitlines():
        if not code.strip():
            continue
        try:
            self.execute(code)
        except BaseException:
            sys.stderr.write("rs274.sh: the interpreter rejected startup code %r\n" % code)
            sys.stderr.flush()
            os._exit(1)
PY
  {
    echo "[PYTHON]"
    echo "TOPLEVEL = $TMP/py/rs274sh_startup.py"
  } >>"$TMP/rs274.ini"
fi

# Libraries unpacked by setup-rs274.sh; a bundled Python stdlib only if setup had to add one.
export LD_LIBRARY_PATH="$PREFIX/usr/lib:$PREFIX/usr/lib/$(uname -m)-linux-gnu${LD_LIBRARY_PATH:+:$LD_LIBRARY_PATH}"
unset PYTHONHOME PYTHONPATH
if compgen -G "$PREFIX/usr/lib/python3.*/encodings/__init__.py" >/dev/null; then
  export PYTHONHOME="$PREFIX/usr"
fi
export RS274SH_STARTUP="$STARTUP"

# -g batch mode (no prompts), -n 2 stop at the first error.
# The interpreter keeps the tool table in $HOME/.tool.mmap: with one HOME for all, runs side by side
# would take each other's tools (or crash).
( cd "$TMP" && export HOME="$TMP" && exec timeout "$TIMEOUT" "$RS274" -i rs274.ini -t tool.tbl -v rs274.var -n 2 -g "$PROGRAM_ABS" ) \
  </dev/null >"$TMP/out" 2>"$TMP/err"
rc=$?

cat "$TMP/out"
grep -vx 'executing' "$TMP/err" >&2

# Python only sees that execute() raised; to show the interpreter's own message, run the
# startup code as a program of its own.
if [[ $rc -ne 0 ]] && grep -q '^rs274.sh: the interpreter rejected startup code' "$TMP/err"; then
  printf '%s\nM2\n' "$STARTUP" >"$TMP/startup.ngc"
  ( cd "$TMP" && "$RS274" -t tool.tbl -v rs274.var -n 2 -g startup.ngc ) </dev/null 2>&1 >/dev/null |
    grep -vx 'executing' | sed 's/^/rs274.sh: startup: /' >&2
  exit 2
fi

case $rc in
  0)   exit 0 ;;
  124) echo "rs274.sh: interpreter still running after ${TIMEOUT}s, stopped (endless loop?)" >&2; exit 124 ;;
  *)   echo "rs274.sh: LinuxCNC interpreter reported an error in $PROGRAM (rs274 exit $rc)" >&2
       # A subroutine file that is not on the path shows up as an o-word search hitting EOF.
       sub=$(sed -n 's/.*seeking o-word: o<\([^>]*\)>.*/\1/p' "$TMP/err" | head -1)
       [[ -n $sub ]] && echo "rs274.sh: hint: no $sub.ngc in the subroutine path ($SUBPATH_ABS)" >&2
       exit 1 ;;
esac
