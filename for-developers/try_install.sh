#!/usr/bin/env bash
# try_install.sh - does ConvoMill start on a clean computer when somebody does what docs/running.md and docs/beside-your-linuxcnc.md say?
#
#   bash for-developers/try_install.sh                       Debian 12, Debian 13 and Ubuntu 24.04, one after the other: about 25 minutes, 2 GB to fetch
#   bash for-developers/try_install.sh debian:12             only that one
#   bash for-developers/try_install.sh debian:13 -- mill     only some tests: their names stand at the end of try_install.py
#
# It needs Docker. Each system is a container that is thrown away: it gets LinuxCNC as linuxcnc.org says (its linuxcnc-install.sh), then this folder as GitHub packs it
# (what is committed), and try_install.py does what the pages say, with LinuxCNC's own simulated mills. Ubuntu 24.04 has no LinuxCNC: there it is the demo only.
# Nothing of this computer is used but Docker, no port is opened. CPUS=3: processors for it. PACKED=file.tar.gz: that archive instead of this folder.
# SAID=folder: everything that LinuxCNC and the console said goes there.
set -euo pipefail

if [[ ${1:-} != --inside ]]; then
  HERE=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)
  IMAGES=()
  while [[ $# -gt 0 && $1 != -- ]]; do IMAGES+=("$1"); shift; done
  [[ $# -gt 0 ]] && shift
  (( ${#IMAGES[@]} )) || IMAGES=(debian:12 debian:13 ubuntu:24.04)
  T=$(mktemp -d)
  trap 'rm -rf "$T"' EXIT
  if [[ -n ${PACKED:-} ]]; then cp "$PACKED" "$T/convomill.tar.gz"
  else git -C "$HERE/.." archive --format=tar.gz --prefix=convomill-main/ -o "$T/convomill.tar.gz" HEAD; fi
  cp "$HERE/try_install.sh" "$HERE/try_install.py" "$T/"
  chmod -R a+rX "$T"
  SAY=(); [[ -n ${SAID:-} ]] && { mkdir -p "$SAID"; SAY=(-v "$(cd "$SAID" && pwd):/said"); }
  BAD=()
  for i in "${IMAGES[@]}"; do
    echo "=== $i"
    docker run --rm --init --name "convomill-install-$$" --cpus "${CPUS:-3}" --cpu-shares 64 --memory 4g -v "$T:/kit:ro" "${SAY[@]}" "$i" \
      nice -n 10 bash /kit/try_install.sh --inside "$@" </dev/null || BAD+=("$i")
  done
  (( ${#BAD[@]} == 0 )) || { echo "try_install.sh: not all right on ${BAD[*]}"; exit 1; }
  echo "try_install.sh: all right on ${IMAGES[*]}"
  exit 0
fi

# ---------------------------------------------------------------- inside, as root
shift
export DEBIAN_FRONTEND=noninteractive
. /etc/os-release
quiet() { "$@" >/tmp/apt.txt 2>&1 || { tail -20 /tmp/apt.txt; exit 1; }; }
if ! command -v linuxcnc >/dev/null; then
  quiet apt-get update
  quiet apt-get install -y python3 procps
  if [[ $ID == debian ]]; then
    quiet apt-get install -y sudo gpg dirmngr curl ca-certificates xvfb xauth
    cd /root
    curl -sSfLO https://www.linuxcnc.org/linuxcnc-install.sh
    { yes || true; } | quiet bash linuxcnc-install.sh
    command -v linuxcnc >/dev/null || { tail -20 /tmp/apt.txt; echo "LinuxCNC did not come"; exit 1; }
  fi
fi
id mill >/dev/null 2>&1 || useradd -m -s /bin/bash mill
H=$(getent passwd mill | cut -d: -f6)
echo "$PRETTY_NAME, $(python3 -V), LinuxCNC $(dpkg-query -W -f '${Version}' linuxcnc-uspace 2>/dev/null || echo none)"
rm -rf "$H/convomill"
SCREEN=() TESTS=("$@")
if command -v linuxcnc >/dev/null; then
  # its helper for realtime runs as root, and a container's root may not open the memory of others: without realtime it needs no root
  chmod u-s /usr/bin/rtapi_app
  SCREEN=(xvfb-run -a -s "-screen 0 1280x1024x24")
elif (( ${#TESTS[@]} == 0 )); then TESTS=(demo); fi
cd "$H"
R=0
setpriv --reuid mill --regid mill --init-groups env HOME="$H" USER=mill LANG=C.UTF-8 TRY_OUT=/tmp/said bash -ec '
  mkdir -p convomill && tar xzf /kit/convomill.tar.gz -C convomill --strip-components=1
  exec "$@"' try "${SCREEN[@]}" python3 -B /kit/try_install.py "$H/convomill" "${TESTS[@]}" || R=$?
if [[ -d /said && -d /tmp/said ]]; then mkdir -p "/said/$ID-$VERSION_ID"; cp /tmp/said/* "/said/$ID-$VERSION_ID/"; chown -R --reference=/said "/said/$ID-$VERSION_ID"; fi
exit $R
