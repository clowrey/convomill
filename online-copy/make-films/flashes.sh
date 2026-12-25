#!/bin/bash
# flashes.sh FOLDER : looks through the pictures of a draft of all pictures (--draft 1) or of a film for flashes: one or a few pictures that are quite unlike those before and after them. Says where; nothing said: none
D=$1; E=$(ls "$D" | head -1 | sed 's/.*\.//'); F=$(ls "$D" | head -1 | sed 's/\..*//')
# how much each picture differs from the one before it; two leaps within a quarter of a second are looked at: is what comes after them like what was there before, or was something in between that was neither?
ffmpeg -v error -framerate 60 -start_number "$((10#$F))" -i "$D/%06d.$E" -vf "scale=480:-1,format=gray,tblend=all_mode=difference,signalstats,metadata=print:key=lavfi.signalstats.YAVG:file=-" -f null - \
 | awk -F= -v first="$((10#$F))" '/YAVG/ { n += 1; if ($2 > 1.2 && last[1] < 1.2) { if (at && n - at <= 15 && n - at > 0) printf "picture %d to %d: %.1f, then %.1f\n", first + at, first + n, was, $2; at = n; was = $2 } last[1] = $2 }
   /YAVG/ && $2 > 1.2 && prev > 1.2 && ($2 > 4 * calm || prev > 4 * calm) && ++many < 0 { } /YAVG/ { prev = $2 }'
