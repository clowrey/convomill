#!/usr/bin/env bash
# make_video.sh DIR NAME: DIR's frames and captions (record.mjs) into DIR/NAME.mp4 (1920x1080, 30 a
# second) with the captions as a track the viewer switches on, and NAME.srt beside it.
set -euo pipefail
cd "${1:?folder}"; N=${2:?name}
ffmpeg -v error -y -f concat -safe 0 -i frames.txt -i captions.srt -map 0:v -map 1:s \
  -vf "fps=30,scale=1920:1080:flags=lanczos,format=yuv420p" -c:v libx264 -preset fast -crf 19 -movflags +faststart \
  -c:s mov_text -metadata:s:s:0 language=eng -disposition:s:0 0 "$N.mp4"
cp captions.srt "$N.srt"
ffprobe -v error -show_entries stream=codec_name,width,height,duration -of csv=p=0 "$N.mp4"; ls -la "$N.mp4"
