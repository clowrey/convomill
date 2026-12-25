#!/usr/bin/env bash
# lcnc-env.sh - run a command with LinuxCNC 2.9.4 uspace (unpacked as a normal user into
# ~/opt by linuxcnc/get-linuxcnc/setup-rs274.sh) visible at its packaged paths
# (/usr/bin, /usr/lib/linuxcnc, /usr/share/linuxcnc, /usr/include/linuxcnc, /etc/linuxcnc).
#
# Usage: linuxcnc/get-linuxcnc/lcnc-env.sh COMMAND [ARGS...]
#   e.g. lcnc-env.sh halcompile --compile cia402_csp.comp
#        LCNC_EXTRA_MODULES=/tmp/mods lcnc-env.sh halrun -f test.hal
#
# No root needed: bubblewrap (bwrap) makes a private mount namespace in which tmpfs copies of
# those directories hold bind mounts of the real entries plus the unpacked LinuxCNC files.
# rtapi_app then runs in "POSIX non-realtime" mode (it is not setuid root here), which is fine
# for loading HAL files and running components, not for timing.
#
#   LCNC_PREFIX         linuxcnc-uspace unpack dir     (default ~/opt/linuxcnc-2.9.4)
#   LCNC_DEV_PREFIX     linuxcnc-uspace-dev unpack dir (default ~/opt/linuxcnc-2.9.4-dev). Only for
#                       compiling HAL components: without it everything else works
#   LCNC_EXTRA_MODULES  dir whose *.so files also appear in /usr/lib/linuxcnc/modules
#                       (so `loadrt` finds components built with halcompile --compile)
#   LCNC_GUI_PREFIX     GUI packages unpacked there (python3-tk, BWidget, TclX, PyOpenGL, GTK 3
#                       typelibs, ...), merged under /usr when the dir exists
#                       (default ~/opt/linuxcnc-gui-deps). For AXIS and GladeVCP windows on a
#                       computer that has not got these packages.
#   LCNC_DIE_WITH_PARENT  1: the command ends when what started this script ends
set -euo pipefail

P=${LCNC_PREFIX:-$HOME/opt/linuxcnc-2.9.4}
D=${LCNC_DEV_PREFIX:-$HOME/opt/linuxcnc-2.9.4-dev}
X=${LCNC_EXTRA_MODULES:-}
G=${LCNC_GUI_PREFIX:-$HOME/opt/linuxcnc-gui-deps}
[[ -f $G/.setup-complete ]] || G=""
GPY=""

# LinuxCNC installed as a package, and none unpacked: everything is at its place already
if [[ ! -x $P/usr/bin/rtapi_app && -z $X ]] && command -v linuxcnc >/dev/null; then exec "$@"; fi

command -v bwrap >/dev/null || { echo "lcnc-env.sh: needs bubblewrap: sudo apt install bubblewrap" >&2; exit 2; }
[[ -x $P/usr/bin/rtapi_app ]] || { echo "lcnc-env.sh: no LinuxCNC in $P (run linuxcnc/get-linuxcnc/setup-rs274.sh)" >&2; exit 2; }

ARGS=(--dev-bind / /)
[[ -n ${LCNC_DIE_WITH_PARENT:-} ]] && ARGS+=(--die-with-parent)

# composite DEST "SKIP NAMES" SRC... : tmpfs on DEST holding every entry of the SRC dirs
# (first SRC wins), except the names in SKIP.
composite() {
  local dest=$1 skip=" $2 " src e n
  shift 2
  local -A seen=()
  ARGS+=(--tmpfs "$dest")
  for src in "$@"; do
    [[ -d $src ]] || continue
    for e in "$src"/* "$src"/.[!.]*; do
      [[ -e $e || -L $e ]] || continue
      n=${e##*/}
      [[ -n ${seen[$n]:-} || $skip == *" $n "* ]] && continue
      seen[$n]=1
      if [[ -L $e ]]; then ARGS+=(--symlink "$(readlink "$e")" "$dest/$n")
      else ARGS+=(--bind "$e" "$dest/$n"); fi
    done
  done
}

# overlay DEST SRC... : read-only overlayfs on DEST of the SRC dirs (first SRC wins), where bwrap
# has overlays (0.10 and later); else the same as composite. composite needs three arguments per
# entry, and bwrap takes at most 9000: /usr/bin alone has about 1800 entries.
overlay() {
  local dest=$1 i
  shift
  if [[ $(bwrap --help 2>&1) == *--ro-overlay* ]]; then      # no pipe: grep -q ends it early, which pipefail reads as no
    for ((i = $#; i >= 1; i--)); do [[ -d ${!i} ]] && ARGS+=(--overlay-src "${!i}"); done
    ARGS+=(--ro-overlay "$dest")
  else
    composite "$dest" "" "$@"
  fi
}

arch=$(uname -m)
overlay /usr/bin "$P/usr/bin" "$D/usr/bin" /usr/bin ${G:+"$G/usr/bin"}
composite /usr/lib "linuxcnc" /usr/lib ${G:+"$G/usr/lib"}
composite /usr/lib/linuxcnc "modules" "$P/usr/lib/linuxcnc"
# Tcl package Linuxcnc (check_config.tcl, ngcgui, haltcl)
composite /usr/lib/tcltk "" "$P/usr/lib/tcltk" /usr/lib/tcltk ${G:+"$G/usr/lib/tcltk"}
composite /usr/lib/linuxcnc/modules "" ${X:+"$X"} "$P/usr/lib/linuxcnc/modules"
# $P/usr/share: Axis's Tcl and images (axis/), gmoccapy, gscreen, qtvcp, glade catalogs
composite /usr/share "linuxcnc" /usr/share "$P/usr/share" ${G:+"$G/usr/share"}
gsv=usr/share/gtksourceview-4/language-specs   # LinuxCNC's gcode.lang next to the stock ones
if [[ -n $G && -d $P/$gsv && -d $G/$gsv && ! -d /$gsv ]]; then
  composite /usr/share/gtksourceview-4 "" "$P/usr/share/gtksourceview-4" "$G/usr/share/gtksourceview-4"
  composite "/$gsv" "" "$P/$gsv" "$G/$gsv"
fi
composite /usr/share/linuxcnc "" "$P/usr/share/linuxcnc" "$D/usr/share/linuxcnc"
if [[ -n $G ]]; then
  # directories both the system and the GUI packages have: merge them one level further down
  # (the system's entries win). Python packages go on PYTHONPATH (below) instead, except gi's
  # _gi_cairo, which has to sit inside the system's gi package (fewer bwrap arguments, see
  # overlay above).
  for d in "$G"/usr/lib/python3/dist-packages/gi "$G"/usr/lib/tcltk/"$arch"-linux-gnu \
           "$G"/usr/share/tcltk "$G"/usr/lib/"$arch"-linux-gnu/girepository-1.0; do
    [[ -d $d ]] || continue
    sys=${d#"$G"}
    if [[ -d $sys ]]; then composite "$sys" "" "$sys" "$d"; fi
  done
  GPY="$G/usr/lib/python3/dist-packages"
  for d in "$G"/usr/lib/python3.[0-9]*; do GPY+=":$d:$d/lib-dynload"; done
  # PyOpenGL picks EGL when WAYLAND_DISPLAY is set (WSLg sets it); AXIS's and gremlin's
  # previews are GLX (Tk and GTK windows on X11/XWayland)
  export PYOPENGL_PLATFORM=${PYOPENGL_PLATFORM:-glx}
  # libraries (GtkSource, GLUT, LAPACK for numpy) without touching the system's lib dir
  export LD_LIBRARY_PATH="$G/usr/lib/$arch-linux-gnu:$G/usr/lib/$arch-linux-gnu/lapack${LD_LIBRARY_PATH:+:$LD_LIBRARY_PATH}"
fi
if [[ -d $D/usr/include/linuxcnc ]]; then      # only for building components
  composite /usr/include "linuxcnc" /usr/include
  ARGS+=(--ro-bind "$D/usr/include/linuxcnc" /usr/include/linuxcnc)
fi
composite /etc "linuxcnc" /etc
ARGS+=(--ro-bind "$P/etc/linuxcnc" /etc/linuxcnc)

export LD_LIBRARY_PATH="$P/usr/lib:$P/usr/lib/$arch-linux-gnu${LD_LIBRARY_PATH:+:$LD_LIBRARY_PATH}"
export PYTHONPATH="$P/usr/lib/python3/dist-packages:$D/usr/lib/python3/dist-packages${PYTHONPATH:+:$PYTHONPATH}${GPY:+:$GPY}"
exec bwrap "${ARGS[@]}" -- "$@"
