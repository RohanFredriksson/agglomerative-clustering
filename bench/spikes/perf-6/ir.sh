#!/usr/bin/env bash
# Instruction counts (callgrind) of one clustering per image and config, for each built variant, run in parallel, with the
# SHA-256 of the clustering bytes compared against base's. Usage: ir.sh "<variants>" "<images>" "<configs>" > results/x.txt
#   configs: rgb8, rgb6, oklab8. Variants are build/<name>/profile (build.sh).
set -uo pipefail
here="$(cd "$(dirname "$0")" && pwd)"; cd "$here"; mkdir -p build/out
args() { case $1 in rgb8) echo "0 8 0";; rgb6) echo "0 6 0";; oklab8) echo "0 8 1";; esac; }
run() {
  v=$1; img=$2; cfg=$3; out=build/out/$v-$img-$cfg.bin
  ir=$(valgrind --tool=callgrind --callgrind-out-file=/dev/null build/$v/profile data/$img.rgba $(args $cfg) $out 2>&1 | grep Collected | awk '{print $4}' | tr -d ,)
  echo "$v $img $cfg $ir $(sha256sum < $out | cut -c1-16)"
}
export -f run args
for img in $2; do for cfg in $3; do for v in $1; do echo "$v $img $cfg"; done; done; done | xargs -P "$(nproc)" -n 3 bash -c 'run "$@"' _ | sort > build/ir-raw.txt
python3 - "$1" <<'PY'
import sys
variants = sys.argv[1].split()
rows = {}
for line in open('build/ir-raw.txt'):
    v, img, cfg, ir, h = line.split()
    rows[(img, cfg, v)] = (int(ir), h)
keys = sorted({(i, c) for i, c, _ in rows})
print('| image | config | ' + ' | '.join(f'{v} Ir' for v in variants) + ' | ' + ' | '.join(f'{v} vs base' for v in variants[1:]) + ' | identical |')
print('|' + '---|' * (2 + 2 * len(variants)))
for img, cfg in keys:
    base = rows[(img, cfg, variants[0])]
    cells = [f'{rows[(img, cfg, v)][0] / 1e6:,.1f} M' for v in variants]
    change = [f'{(rows[(img, cfg, v)][0] / base[0] - 1) * 100:+.2f}%' for v in variants[1:]]
    same = all(rows[(img, cfg, v)][1] == base[1] for v in variants)
    print(f'| {img} | {cfg} | ' + ' | '.join(cells) + ' | ' + ' | '.join(change) + f' | {"yes" if same else "NO"} |')
PY
