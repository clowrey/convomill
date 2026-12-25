#!/usr/bin/env bash
# old-names.sh - for a LinuxCNC configuration that still names the folders from before: makes those names again, beside the new folders.
#
#   bash linuxcnc/old-names.sh           says what it makes. Again and again is fine: what is there stays
#   bash linuxcnc/old-names.sh --gone    takes away what it has made, and nothing else
#
# The subroutines (ngc) and the tool change get a link; the programs that LinuxCNC starts (display.sh, run-web.sh, server.py) find their own files from where they lie, so
# each gets a few lines that start the real one. OLD_NAME: what the old folders are called before the "-" (convomill).
#
# One line in an INI it can't help with: PROGRAM_PREFIX = .../tests/programs. The examples are in examples/programs now, your own programs best in
# ~/.local/share/convomill/programs (python3 server/programs/own_programs.py --from OLD_FOLDER copies them there).
set -euo pipefail
REPO=$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)
OLD=${OLD_NAME:-convomill} MARK="made by old-names.sh"
[[ $OLD =~ ^[a-z][a-z0-9-]*$ ]] || { echo "old-names.sh: OLD_NAME is a word of small letters" >&2; exit 2; }
cd "$REPO"
links=("ngc linuxcnc/subroutines" "linuxcnc/$OLD-native/$OLD-toolchange.hal linuxcnc/convomill-toolchange.hal")
starts=("linuxcnc/$OLD-web/display.sh linuxcnc/display.sh bash" "linuxcnc/$OLD-web/run-web.sh server/run-web.sh bash" "linuxcnc/$OLD-web/server.py server/server.py python3")

if [[ ${1:-} == --gone ]]; then
  for l in "${links[@]}"; do read -r at _ <<<"$l"; [[ ! -L $at ]] || rm -- "$at"; done
  for s in "${starts[@]}"; do read -r at _ <<<"$s"; if [[ -f $at ]] && grep -qF "$MARK" "$at"; then rm -- "$at"; fi; done
  rmdir "linuxcnc/$OLD-native" "linuxcnc/$OLD-web" 2>/dev/null || true
  exit 0
fi
for l in "${links[@]}"; do
  read -r at to <<<"$l"
  if [[ -e $at || -L $at ]]; then continue; fi
  mkdir -p "$(dirname "$at")"
  ln -s "$REPO/$to" "$at"; echo "$at -> $to"
done
for s in "${starts[@]}"; do
  read -r at to with <<<"$s"
  [[ -e $at ]] && continue
  mkdir -p "$(dirname "$at")"
  if [[ $with == bash ]]; then printf '#!/usr/bin/env bash\n# %s: %s lies in %s now\nexec bash %q "$@"\n' "$MARK" "$(basename "$at")" "$to" "$REPO/$to" >"$at"
  else printf '#!/usr/bin/env python3\n# %s: %s lies in %s now\nimport os, sys\nos.execv(sys.executable, [sys.executable, "%s", *sys.argv[1:]])\n' "$MARK" "$(basename "$at")" "$to" "$REPO/$to" >"$at"; fi
  chmod +x "$at"; echo "$at starts $to"
done
