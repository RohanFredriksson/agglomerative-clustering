#!/usr/bin/env bash
# Instruction counts of one mapping call (mapdriver.cpp's mapping_call, under callgrind) per variant, image, k and method,
# with each output's hash compared to the first variant's. Variants must be built first (build.sh, native).
# Usage: map-ir.sh "<variants>" "<images>" "<ks>" "<methods: none fs atkinson ordered>" > results/x.txt
set -euo pipefail
here="$(cd "$(dirname "$0")" && pwd)"; cd "$here"
variants=($1); images=($2); ks=($3); methods=($4)
declare -A code=([none]=-1 [fs]=0 [atkinson]=1 [ordered]=2)
for v in "${variants[@]}"; do
  [ -x build/$v/mapdriver ] || clang++ -std=c++17 -O2 -g -Ibuild/$v/src mapdriver.cpp -o build/$v/mapdriver
done
mkdir -p build/ir build/pal
jobs=()
for img in "${images[@]}"; do
  w=$(node -e "console.log(require('./data/images.json')['$img'].width)")
  for k in "${ks[@]}"; do
    # One palette per image and k, written by the first variant, so every variant maps with the same palette.
    PALFILE=build/pal/$img-$k.bin build/${variants[0]}/mapdriver data/$img.rgba $w 0 $k -1 1 >/dev/null
    for m in "${methods[@]}"; do
      for v in "${variants[@]}"; do
        out=build/ir/$v-$img-$k-$m
        ( PALFILE=build/pal/$img-$k.bin valgrind --tool=callgrind --callgrind-out-file=$out.cg --toggle-collect='mapping_call*' \
            build/$v/mapdriver data/$img.rgba $w 0 $k ${code[$m]} 1 > $out.txt 2>$out.log ) &
        jobs+=($!)
        while [ $(jobs -rp | wc -l) -ge 4 ]; do sleep 0.5; done
      done
    done
  done
done
wait
ir() { grep -m1 '^summary:\|^totals:' $1.cg | awk '{print $2}'; }
header="| image | k | method |"; sep="|---|---|---|"
for v in "${variants[@]}"; do header="$header $v Ir |"; sep="$sep---|"; done
for v in "${variants[@]:1}"; do header="$header $v vs ${variants[0]} |"; sep="$sep---|"; done
echo "$header identical |"; echo "$sep---|"
for img in "${images[@]}"; do for k in "${ks[@]}"; do for m in "${methods[@]}"; do
  row="| $img | $k | $m |"; first=$(ir build/ir/${variants[0]}-$img-$k-$m); h0=$(grep HASH build/ir/${variants[0]}-$img-$k-$m.txt)
  same=yes; rest=""
  for v in "${variants[@]}"; do
    n=$(ir build/ir/$v-$img-$k-$m); row="$row $(awk -v n=$n 'BEGIN{printf "%.1f M", n/1e6}') |"
    [ "$(grep HASH build/ir/$v-$img-$k-$m.txt)" = "$h0" ] || same=NO
    [ $v = ${variants[0]} ] || rest="$rest $(awk -v a=$n -v b=$first 'BEGIN{printf "%+.2f%%", (a/b-1)*100}') |"
  done
  echo "$row$rest $same |"
done; done; done
