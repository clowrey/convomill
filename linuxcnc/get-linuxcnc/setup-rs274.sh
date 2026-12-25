#!/usr/bin/env bash
# setup-rs274.sh - install LinuxCNC 2.9.4's standalone G-code interpreter (rs274, "sai")
# into ~/opt/linuxcnc-2.9.4 as a normal user: `apt-get download` + `dpkg-deb -x`, no sudo.
# It brings all of the linuxcnc-uspace package, so the simulated machine runs from it as well.
#
# Usage: linuxcnc/get-linuxcnc/setup-rs274.sh [--force]
#   --force        delete the previous install and do it again
#   RS274_PREFIX   install directory (default ~/opt/linuxcnc-2.9.4)
#
# Idempotent: exits at once if an earlier run finished (marker file $PREFIX/.setup-complete).
# Needs: Ubuntu with the 'universe' component in apt's lists (26.04 ships linuxcnc-uspace 2.9.4).
set -euo pipefail

PREFIX="${RS274_PREFIX:-$HOME/opt/linuxcnc-2.9.4}"
FORCE=0
case "${1:-}" in
  "") ;;
  --force) FORCE=1 ;;
  -h|--help) awk 'NR > 1 && /^#/ { sub(/^# ?/, ""); print; next } NR > 1 { exit }' "$0"; exit 0 ;;
  *) echo "usage: $0 [--force]" >&2; exit 2 ;;
esac

die() { echo "setup-rs274: $*" >&2; exit 1; }
say() { echo "setup-rs274: $*"; }

RS274="$PREFIX/usr/bin/rs274"
MARKER="$PREFIX/.setup-complete"
DEBS="$PREFIX/debs"
MA="$(uname -m)-linux-gnu"                     # multiarch dir, e.g. x86_64-linux-gnu
LIBPATH="$PREFIX/usr/lib:$PREFIX/usr/lib/$MA"   # what rs274.sh puts in LD_LIBRARY_PATH

if [[ $FORCE -eq 0 && -f $MARKER && -x $RS274 ]]; then
  say "already installed in $PREFIX ($(cat "$MARKER")); --force to reinstall"
  exit 0
fi

for c in apt-get apt-cache dpkg-deb ldd; do
  command -v "$c" >/dev/null || die "'$c' not found (this script expects Ubuntu/Debian)"
done

if [[ $FORCE -eq 1 && -d $PREFIX ]]; then
  [[ $PREFIX == /?*/?* && $PREFIX != "$HOME" ]] || die "refusing to delete suspicious PREFIX '$PREFIX'"
  say "removing previous install in $PREFIX"
  rm -rf "$PREFIX/usr" "$PREFIX/etc" "$PREFIX/lib" "$PREFIX/debs" "$MARKER"
fi
mkdir -p "$DEBS"

# --- which linuxcnc-uspace version apt offers ------------------------------------------
CAND=$(apt-cache policy linuxcnc-uspace 2>/dev/null | awk '/Candidate:/ {print $2}')
[[ -n $CAND && $CAND != "(none)" ]] ||
  die "apt knows no linuxcnc-uspace package. It is in Ubuntu 'universe' (26.04: 1:2.9.4-2ubuntu4); an admin must enable universe and run 'apt update'."
case $CAND in
  *:2.9.4-*|2.9.4-*) ;;
  *) echo "setup-rs274: warning: apt offers linuxcnc-uspace $CAND, not 2.9.4; continuing" >&2 ;;
esac

# fetch PKG [VERSION]: download PKG's .deb into $DEBS (unless already there) and unpack it.
fetch() {
  local pkg=$1 ver=${2:-} spec=$1 deb
  [[ -n $ver ]] && spec="$pkg=$ver"
  if ! compgen -G "$DEBS/${pkg}_*.deb" >/dev/null; then
    say "downloading $spec"
    ( cd "$DEBS" && apt-get download "$spec" ) || die "apt-get download $spec failed (stale apt lists? an admin may need to run 'apt update')"
  fi
  for deb in "$DEBS/${pkg}"_*.deb; do
    dpkg-deb -x "$deb" "$PREFIX"
  done
}

# Debian package name for a library soname (libfoo_bar.so.2 -> libfoo-bar2, libx1.so.3 -> libx1-3),
# trying the t64 variant Ubuntu uses since 24.04 when the plain name does not exist.
pkg_for_soname() {
  local so=$1 name ver cand
  case $so in
    libboost_python*) echo "$BOOST_PKG"; return ;;
    libpython3.*.so.*) ver=${so#libpython}; ver=${ver%%.so*}
                       echo "libpython$ver libpython$ver-minimal libpython$ver-stdlib"; return ;;
  esac
  name=${so%%.so.*}; ver=${so##*.so.}; ver=${ver%%.*}; name=${name//_/-}
  if [[ $name =~ [0-9]$ ]]; then cand="$name-$ver"; else cand="$name$ver"; fi
  for p in "$cand" "${cand}t64"; do
    if apt-cache show "$p" >/dev/null 2>&1; then echo "$p"; return; fi
  done
  return 1
}

missing_sonames() {
  LD_LIBRARY_PATH="$LIBPATH" ldd "$RS274" | awk '/=> not found/ {print $1}' | sort -u
}

# --- linuxcnc-uspace (rs274 + its interpreter libraries) and boost-python ---------------
fetch linuxcnc-uspace "$CAND"
[[ -x $RS274 ]] || die "linuxcnc-uspace $CAND has no usr/bin/rs274"

BOOST_PKG=$(apt-cache show "linuxcnc-uspace=$CAND" | awk '/^Depends:/ {print; exit}' |
            grep -o 'libboost-python[0-9.]*[0-9]' | head -1 || true)
[[ -n $BOOST_PKG ]] || die "could not find the libboost-python dependency of linuxcnc-uspace $CAND"
fetch "$BOOST_PKG"

# --- anything else rs274 links against that this system lacks ----------------------------
if [[ ${RS274_BUNDLE_PYTHON:-0} == 1 ]]; then        # testing aid: force a private Python
  pyso=$(LD_LIBRARY_PATH="$LIBPATH" ldd "$RS274" | awk '$1 ~ /^libpython3/ {print $1; exit}')
  for p in $(pkg_for_soname "$pyso"); do fetch "$p"; done
fi
for round in 1 2 3 4 5; do
  miss=$(missing_sonames)
  [[ -z $miss ]] && break
  [[ $round -eq 5 ]] && die "still missing after 5 rounds: $(echo $miss)"
  for so in $miss; do
    pkgs=$(pkg_for_soname "$so") || die "no package found for missing library $so"
    for p in $pkgs; do fetch "$p"; done
  done
done

# --- Python: rs274 starts an embedded Python, which needs its standard library ------------
PYVER=$(LD_LIBRARY_PATH="$LIBPATH" ldd "$RS274" | awk '$1 ~ /^libpython3/ {sub(/^libpython/, "", $1); sub(/\.so.*/, "", $1); print $1; exit}')
[[ -n $PYVER ]] || die "rs274 does not link libpython3 (unexpected for 2.9.4)"
if [[ ! -f $PREFIX/usr/lib/python$PYVER/encodings/__init__.py && ! -f /usr/lib/python$PYVER/encodings/__init__.py ]]; then
  say "system has no Python $PYVER standard library; bundling it"
  for p in "libpython$PYVER-minimal" "libpython$PYVER-stdlib"; do fetch "$p"; done
fi

# --- check it runs ----------------------------------------------------------------------
t=$(mktemp -d)
trap 'rm -rf "$t"' EXIT
printf 'G20 G90\nG0 X1.5 Y2\nM2\n' > "$t/check.ngc"
: > "$t/check.var"; : > "$t/check.tbl"
env_args=(LD_LIBRARY_PATH="$LIBPATH")
[[ -f $PREFIX/usr/lib/python$PYVER/encodings/__init__.py ]] && env_args+=(PYTHONHOME="$PREFIX/usr")
if ! out=$(cd "$t" && env "${env_args[@]}" "$RS274" -t check.tbl -v check.var -g check.ngc 2>&1 </dev/null) ||
   ! grep -q 'STRAIGHT_TRAVERSE(1.5000, 2.0000' <<<"$out"; then
  echo "$out" >&2
  die "rs274 test run failed (output above)"
fi

echo "linuxcnc-uspace $CAND, $BOOST_PKG, python $PYVER" > "$MARKER"
say "installed rs274 in $PREFIX ($(du -sh "$PREFIX" | cut -f1)); $(cat "$MARKER")"
say "run programs with linuxcnc/get-linuxcnc/rs274.sh PROGRAM.ngc"
# what the simulated machine needs beside it (linuxcnc/get-linuxcnc/lcnc-env.sh, and LinuxCNC's own start script)
need=()
command -v bwrap >/dev/null || need+=(bubblewrap)
[[ -x /usr/bin/tclsh8.6 ]] || need+=(tcl8.6)
command -v pgrep >/dev/null || need+=(procps)
if (( ${#need[@]} )); then say "for the simulated machine also: sudo apt install ${need[*]}"; fi
