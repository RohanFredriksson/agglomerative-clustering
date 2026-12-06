# Perf spike 5: the stages around the search, and ordered dithering

Base: this branch's `src/` (master at 3d91765; its WebAssembly is byte-identical to `dist/clustering.wasm`). Every variant is a patch in `variants/` applied to a copy of `src/` (`build.sh`); nothing in `src/` changed. Every number comes from a script here and a file in `results/`.

Machine: a cloud container, 4 vCPUs of an Intel Xeon at 2.30 GHz, Node 22.23, Emscripten 6.0.12 (the shipped `build:wasm` flags), clang 18 `-O2 -g` for the native builds and callgrind. Load average 0.7 to 1.4 during the timings. Images (`make-data.mjs`, `data/`, gitignored): kodim23, kodim03 and kodim14 as they are, and a 3072 x 3072 mosaic of all 24 Kodak photos (9.4 MP), standing in for the large photos of the chain spike, which aren't in the repo.

## Summary

- **Where the time is now** (callgrind, kodim23, RGB full precision, 917 M instructions): `WardGrid::search` 59% (left alone: perf-3, perf-4 and the chain spike worked it over), `remove` 6.4%, `offer` 5.4%, `ClusteringJob::write` about 6% (of which the merge sort by height is 3.6% and the checksum 1.7%), `link` 4.4%, `count_occupied` 2.3%. In mapping at k = 16, ordered dithering is 464 M instructions, half a clustering (Floyd–Steinberg 199 M, none 24 M), nearly all of it the recipe steps' four-wide palette scan (`scan_nearest`).
- **Exact gain 1, writing the clustering (`crc8+radix+r11`): 2 to 7% of clustering time, byte-identical.**
  - The checksum went byte by byte with a range test on every byte; it now goes 8 bytes at a time with eight tables, as `crc32` in `shared.js` already does (`crc8.patch`).
  - The records were ordered by a bottom-up merge sort (17 passes over 72,000 merges on kodim23). Merges are appended in chain order with increasing merged ids, so a stable sort by height alone gives the same order; it is now a least-significant-digit radix sort on the height's bits (non-negative doubles order as their bits do), 11-bit digits, skipping a digit that is the same in every merge, resumable between blocks like every stage (`radix.patch`, `r11.patch`).
  - Instructions: -4.1 to -4.4% on the three photos at full precision, -3.1 to -3.4% at `precision: 6`, -3.5 to -3.8% in OKLab; mosaic -3.5%, -2.3%, -1.7% (`results/ir-small.txt`, `results/ir-mosaic.txt`). WebAssembly (11 runs alternating, median): the base is slower on every row, 3.6 to 7.3% on the photos and 2.0 to 4.3% on the mosaic (`results/time-cluster-2.txt`; an earlier 7-run set in `results/time-cluster.txt`). `.wasm` 141 bytes smaller.
- **Exact gain 2, ordered dithering (`pack`): 5 to 10% of mapping time at k = 16, byte-identical.** For a target inside the cube (every recipe step but those whose carried error pushes them far out), squared distances are under 2^24, so the scan packs `distance * 128 + position` into one 32-bit key per lane: the least key is the nearest entry with ties to the smaller position (palette order is RGB key order), exactly the old rule, in one vector minimum per group and one over four lanes, instead of tracking the best group and breaking ties lane by lane. Targets outside the cube keep the old scan. Instructions -3 to -5% at k = 4, -7 to -9% at 16, -10 to -12% at 64 and 96 (`results/ir-pack-raw.txt`, three photos, all hashes equal); WebAssembly at k = 16: ordered -5.3 to -9.8%, indexed ordered -6.1 to -8.7%, Floyd–Steinberg and undithered unchanged (`results/time-map-pack.txt`). `.wasm` 111 bytes smaller.
- **Tried and dropped: signed count conversions (`sconv`).** `exact_bounds` spends 13.5 M instructions converting unsigned counts to floats, which has no single instruction on x86; counts are below 2^31 except, in principle, near the root of a huge partly transparent image (the shift caps the total, but each colour counts at least 1), so the variant used the signed conversion behind a flag that a count above 2^31 sets. No change natively (`results/ir-sconv-small.txt`) and none in WebAssembly beyond noise (`results/time-cluster.txt`).

## Identity

Clusterings: SHA-256 of the bytes equal to base for every variant on kodim23, kodim03 and kodim14 in RGB at 8 and 6 bits and OKLab, and on the mosaic in all three for `crc8+radix+r11`; every WebAssembly timing row compares outputs (all `yes`). Mapping: `pack`'s hashes equal base's for ordered dithering at k = 4, 16, 64 and 96 on the three photos (native), and in WebAssembly for ordered, indexed ordered, Floyd–Steinberg and undithered at k = 16 on all four images. Not yet run on these variants: the repo's suite (`test/golden.test.js`, `test/dither-methods.test.js` against its JavaScript reference), `scripts/asan-test.sh`, `scripts/native.sh fuzz` (`fuzz_identical`) and `scripts/native.sh round`; landing them in `src/` should run those.

## Re-run

```sh
npm run build
node bench/spikes/perf-5/make-data.mjs
cd bench/spikes/perf-5
./build.sh base crc8 radix radix+r11 crc8+radix+r11 sconv crc8+radix+r11+sconv pack
./ir.sh "base crc8 radix radix+r11 crc8+radix+r11" "kodim23 kodim03 kodim14" "rgb8 rgb6 oklab8" > results/ir-small.txt
./ir.sh "base crc8+radix+r11" "mosaic" "rgb8 rgb6 oklab8" > results/ir-mosaic.txt
source ~/.local/share/emsdk/emsdk_env.sh
for v in base crc8+radix+r11 sconv crc8+radix+r11+sconv pack; do ./make-dist.sh $v; done
node time-dist.mjs cluster 11 kodim14,kodim03,kodim23,mosaic rgb8,rgb6,oklab8 sort+crc=./build/dist-crc8+radix+r11 base=./build/dist-base > results/time-cluster-2.txt
node time-dist.mjs map 11 kodim23,kodim03,kodim14,mosaic ordered,ordered:indices,fs,none base=./build/dist-base pack=./build/dist-pack > results/time-map-pack.txt
# mapping instructions: clang++ -std=c++17 -O2 -g -Ibuild/<v>/src mapdriver.cpp -o build/<v>/mapdriver, then
# valgrind --tool=callgrind --toggle-collect='mapping_call*' build/<v>/mapdriver data/kodim23.rgba 768 0 16 2 1
```

`exports.mjs`, `make-dist.sh` and `time-dist.mjs` are perf-4's, `mapdriver.cpp` perf-3's.

## Not pursued

- `remove`, `link`, `offer`, `count_occupied`: each 2 to 6%, none with an obvious exact change; the line profile of `remove` is mostly the bounds recompute perf-4 added, whose cost is the conversion above.
- The search itself (59%): the earlier spikes' open lead (a bucket split by count class) lost in perf-4.
- The out-of-cube scan for ordered dithering (e-ink palettes, where carried error leaves the cube): its distances need 32 bits, so the packed key doesn't apply; not measured how often fixed palettes take that path.
