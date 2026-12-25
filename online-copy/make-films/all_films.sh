#!/bin/bash
# all_films.sh WORK VIDEOS [FILM.mjs ...] : takes one film after the other, for hours and by itself (README.md). WORK: for the single pictures, a few GB for each film; they are deleted when the
# film is made and checked. VIDEOS: finished films only, each with its words (.srt), a text for the upload (.txt) and a picture (.jpg). Started again it goes on at the picture where it stopped; a film
# that is there is left alone. WORK/state.txt says how far it is and ends with DONE or FAILED, WORK/log.txt has everything.
set -u; umask 002; HERE=$(cd "$(dirname "$0")" && pwd); W=$1; V=$2; shift 2; mkdir -p "$W"; [ -d "$V" ] || { echo "no folder $V"; exit 1; }
[ $# -gt 0 ] || set -- "$HERE"/films/*.mjs
exec >>"$W/log.txt" 2>&1
say() { echo "$(date '+%F %T') $*"; echo "$*" > "$W/state.txt"; }
fail() { say "FAILED: $*"; exit 1; }
of() { "${NODE:-node}" -e 'const q=JSON.parse(require("fs").readFileSync(process.argv[1],"utf8"));console.log(q[process.argv[2]])' "$1" "$2"; }
count() { find "$1" -name '[0-9]*.png' -size +0 2>/dev/null | wc -l; }
n=0; bad=""
for F in "$@"; do
  n=$((n + 1)); B=$(basename "$F" .mjs); O="$W/$B"; mkdir -p "$O"
  [ -f "$O/made.txt" ] && [ -f "$V/$(cat "$O/made.txt").mp4" ] && continue
  say "film $n of $#: $B, its pictures"; still=0; ok=""
  for go in 1 2 3 4 5 6 7 8 9 10 11 12; do
    [ "$(df -Pk "$W" | awk 'NR==2{print int($4/1048576)}')" -lt 40 ] && fail "less than 40 GB are free in $W"
    was=$(count "$O/frames")
    if bash "$HERE/in_box.sh" "$F" "$O" --gpu "${GPU:-intel}" --profile "$W/profile"; then ok=1; break; fi
    now=$(count "$O/frames"); echo "$B: go $go ended, $now pictures"
    if [ "$now" -gt $((was + 30)) ]; then still=0; else still=$((still + 1)); fi
    [ $still -ge 3 ] && break
    sleep 10
  done
  [ -n "$ok" ] || { say "film $n of $#: $B: given up, see $W/log.txt"; bad="$bad $B"; continue; }
  N=$(of "$O/film.json" name); P=$(of "$O/film.json" pictures); T="$O/film.mp4.part"
  "${NODE:-node}" "$HERE/flashes.mjs" "$O/frames" || echo "!!! $B has flashes: look at these pictures"
  say "film $n of $#: $B, all $P pictures are there: making the film"
  # for YouTube: H.264 High, 60 whole pictures a second, half a second between key pictures, BT.709 and said so, better than what it asks for, the index in front
  ffmpeg -v error -y -framerate 60 -start_number 0 -i "$O/frames/%06d.png" -vf "scale=out_color_matrix=bt709:out_range=tv:flags=lanczos+accurate_rnd+full_chroma_int,format=yuv420p,setsar=1,setparams=range=tv:color_primaries=bt709:color_trc=bt709:colorspace=bt709" \
    -c:v libx264 -preset "${PRESET:-slow}" -profile:v high -level:v 5.2 -crf "${CRF:-12}" -aq-mode 3 -g 30 -keyint_min 30 -sc_threshold 0 -bf 2 -flags +cgop -threads 5 \
    -color_range tv -colorspace bt709 -color_primaries bt709 -color_trc bt709 -movflags +faststart -an -f mp4 "$T" || { bad="$bad $B(encoding)"; say "film $n of $#: $B could not be encoded"; continue; }
  # looked through from its first picture to its last before it goes anywhere
  E=$(ffmpeg -v error -xerror -i "$T" -f null - 2>&1 | head -5); C=$(ffprobe -v error -select_streams v:0 -count_packets -show_entries stream=nb_read_packets,width,height,r_frame_rate -of csv=p=0 "$T")
  [ -z "$E" ] && [ "$C" = "3840,2160,60/1,$P" ] || { bad="$bad $B(check)"; say "film $n of $#: $B is not whole: $C and not $P pictures. $E"; continue; }
  "${NODE:-node}" "$HERE/upload_text.mjs" "$O/film.json" > "$O/upload.txt"
  A="$O/cover.png"; [ -s "$A" ] || A="$O/frames/$(printf %06d $((P - 1))).png"
  # (the 3D view alone, without the words round it)
  ffmpeg -v error -y -i "$A" -vf "crop=2664:1498:1176:340,scale=1280:720:flags=lanczos" -q:v 2 "$O/cover.jpg"
  put() { cp "$1" "$V/$2.part" && chmod 0664 "$V/$2.part" && mv -f "$V/$2.part" "$V/$2"; }
  put "$O/film.srt" "$N.srt" && put "$O/upload.txt" "$N.txt" && put "$O/cover.jpg" "$N.jpg" && put "$T" "$N.mp4" || { bad="$bad $B(copying)"; continue; }
  [ "$(stat -c %s "$T")" = "$(stat -c %s "$V/$N.mp4")" ] || { bad="$bad $B(copying)"; continue; }
  mkdir -p "$O/few"; for i in 1 2 3 4 5 6; do ffmpeg -v error -y -i "$O/frames/$(printf %06d $((P * (2 * i - 1) / 12))).png" -vf scale=1280:-2 -q:v 3 "$O/few/$i.jpg"; done
  echo "$N" > "$O/made.txt"; rm -rf "$O/frames" "$T"
  say "film $n of $#: $N is made, $(stat -c %s "$V/$N.mp4" | awk '{printf "%.0f MB", $1 / 1e6}')"
done
[ -z "$bad" ] || fail "not made:$bad. The others are there. Started again, it tries these once more"
say "DONE: $# films in $V"
