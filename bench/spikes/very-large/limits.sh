#!/usr/bin/env bash
# Runs limits.mjs over the sizes in the brief, one process each. Output: results/limits.txt
cd "$(dirname "$0")/../../.." && mkdir -p bench/spikes/very-large/results
out=bench/spikes/very-large/results/limits.txt; : > "$out"
echo "# $(date -u +%F) $(node -v), dist $(node -p 'require("./package.json").version'), $(nproc) cores, $(free -g | awk '/Mem/{print $2}') GB RAM" >> "$out"
run() { node --max-old-space-size=8192 bench/spikes/very-large/limits.mjs "$@" >> "$out" 2>&1; }
run mosaic 12288 8192
run mosaic 16896 12288
run mosaic 21504 16384
run mosaic 22000 22000
run mosaic 23040 23040
run mosaic 22000 22000 p6
run mosaic 22000 22000 oklab
run shifted 12288 8192
run shifted 16896 12288
run shifted 21504 16384
run shifted 22000 22000 p6
run alpha 12288 8192
run alpha 22000 22000
