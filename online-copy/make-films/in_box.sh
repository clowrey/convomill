#!/bin/bash
# in_box.sh FILM.mjs OUT [film.mjs's options] : a demo service of its own on a copy of the console in empty folders, so that every go begins alike and nothing is left behind; then the film
set -u; HERE=$(cd "$(dirname "$0")" && pwd); WEB=$(cd "$HERE/../../server" && pwd); ROOT=$(cd "$HERE/../.." && pwd); H=$(mktemp -d); mkdir -p "$H/voice" "$H/tree"; PORT=${PORT:-8399}
(exec 3<>"/dev/tcp/127.0.0.1/$PORT") 2>/dev/null && { echo "!!! port $PORT is taken: give PORT=another"; exit 1; }
( cd "$ROOT" && tar cf - --exclude=./.git --exclude=./docs --exclude=./pcb . ) | tar xf - -C "$H/tree"
( cd "$H/tree/${WEB#"$ROOT"/}" && HOME=$H TZ=UTC DP_WEB_HISTORY=$H/hist CONVOMILL_VOICE_CONFIG_DIR=$H/voice CONVOMILL_VOICE_CONFIG_DIR=$H/voice DP_WEB_DEMO_TOOLS=$H/tools.tbl DP_WEB_LOGIN=$H/login.json exec python3 -B server.py --demo --host 127.0.0.1 --port "$PORT" >"$H/log" 2>&1 ) & S=$!
trap 'kill $S 2>/dev/null; rm -rf "$H"' EXIT
for _ in $(seq 100); do (exec 3<>"/dev/tcp/127.0.0.1/$PORT") 2>/dev/null && break; sleep 0.2; done
kill -0 $S 2>/dev/null || { echo "!!! the service did not start"; cat "$H/log"; exit 1; }
"${NODE:-node}" "$HERE/film.mjs" "$1" "$2" --url "http://127.0.0.1:$PORT/" "${@:3}"
