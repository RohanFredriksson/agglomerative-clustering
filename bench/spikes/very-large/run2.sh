#!/usr/bin/env bash
# The 'varied' kind, added after the 'shifted' downscale result (whose wrapped colours make edges that downscaling blurs).
cd "$(dirname "$0")/../../.." && r=bench/spikes/very-large/results
n() { node --max-old-space-size=12288 bench/spikes/very-large/"$@"; }
{ n limits.mjs varied 12288 8192; n limits.mjs varied 21504 16384; n limits.mjs varied 22000 22000; n limits.mjs varied 22000 22000 p6; } >> $r/limits-varied.txt 2>&1
n recipe.mjs exact varied 6144 4096 >> $r/exact.txt 2>&1
n recipe.mjs down varied 12288 8192 >> $r/down.txt 2>&1
n recipe.mjs over varied 32768 32768 >> $r/over-varied.txt 2>&1
echo done >> $r/over-varied.txt
