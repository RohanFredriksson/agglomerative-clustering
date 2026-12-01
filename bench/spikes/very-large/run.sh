#!/usr/bin/env bash
# Everything in the brief after limits.sh, one process per line, sequentially (timings on an otherwise idle machine).
cd "$(dirname "$0")/../../.." && r=bench/spikes/very-large/results && mkdir -p $r
n() { node --max-old-space-size=12288 bench/spikes/very-large/"$@"; }
{ echo "# $(date -u +%F) $(node -v), dist $(node -p 'require("./package.json").version')"
  n shift.mjs 3072 2048 2; n shift.mjs 3072 2048 3; n shift.mjs 3072 2048 8; } > $r/shift.txt 2>&1
{ n recipe.mjs exact mosaic 3072 2048; n recipe.mjs exact alpha 3072 2048; n recipe.mjs exact mosaic 3072 2048 p6
  n recipe.mjs exact mosaic 3072 2048 oklab; n recipe.mjs exact mosaic 6144 4096; n recipe.mjs exact alpha 6144 4096; } > $r/exact.txt 2>&1
{ n recipe.mjs down mosaic 12288 8192; n recipe.mjs down shifted 12288 8192; } > $r/down.txt 2>&1
{ n recipe.mjs over mosaic 32768 32768; n recipe.mjs over shifted 32768 32768; } > $r/over.txt 2>&1
echo done >> $r/over.txt
