# Perf spike 7: the scan, grid reviews, the candidate cache, chunk bounds, recipe steps

Base: master at 21a5438 (4.3.3 unreleased, with perf-5 and perf-6 merged); its WebAssembly is byte-identical to `dist/clustering.wasm` (94,856 bytes). Variants are patches in `variants/` over a copy of `src/` (`build.sh`); nothing in `src/` changed. Same machine, tools and scripts as perf-6. Images: perf-5's (three Kodak photos and the 3072 x 3072 mosaic), plus `flat` (`make-flat.mjs`): kodim23 mapped to 64 colours undithered, a stand-in for graphics, where 77.5% of pixels are the same colour as the one before (11.7% in kodim23).

The profile these started from (callgrind, RGB full precision): `WardGrid::search` 58% on kodim23 and 59% on the mosaic (plus 4 to 5% of iterator and vector code inlined into it), `offer` 5.7% and 7.0%, `remove` 6.7% and 4.1%, the pixel scan 1.8% and 7.8%, `link` 4.1% and 2.7%, `count_occupied` 2.4% and 1.5%.

## Summary

Diminishing returns: of five ideas, one gives a small, consistent gain in WebAssembly, two that save instructions natively are slower in WebAssembly, one doesn't pay, and one wasn't worth building.

- **Kept: a binary search for the first grid size (`bsearch`): 0.1 to 2.4% faster clustering on photos, 4% on the flat image, byte-identical, +217 bytes.** The first review of the grid's size has every colour as a cluster and counted occupied cells for every size from the finest (128) down, one full pass each: 8 passes on kodim23 (128 down to 25), 576k of the run's 712k clusters counted. The size only affects speed, so the first review now halves between the sizes (4 or 5 passes). Instructions −0.2 to −1.7% (`results/ir-bsearch.txt`); WebAssembly, 15 runs, median: −0.1 to −2.4% on photos and the mosaic, −4.1% on the flat image (`results/time-cluster-each.txt`). The progress fraction assumes the size index only falls during a review; landing this needs that changed for the first review.
- **Dropped, faster natively but slower in WebAssembly:**
  - **`offer2`, a binary search for a candidate's place in the cache list,** then a plain shift loop: −0.2 to −2.7% instructions (`results/ir-offer2.txt`; with `memmove`, `offer`, it lost on Kodak, `results/ir-offer.txt`), but +0.3 to +3.0% time in WebAssembly (`results/time-cluster-each.txt`), probably the unpredictable branches of the halving.
  - **`runs`, a pixel the same colour as the one before adds to its total without the hash lookup:** −14.6% instructions on the flat image, +0.1 to +0.2% on photos (`results/ir-runs-flat.txt`, `results/ir-runs.txt`), but 40% slower on the flat image in WebAssembly (1.58 to 2.22 ms; `results/time-cluster-each.txt`).
- **Dropped: reusing the previous recipe step (`reuse`).** A target within half of the previous pick's distance to its nearest other entry is strictly nearest that pick (triangle inequality, so no tie), which would skip the scan. Recipe steps mostly alternate between entries, so it rarely holds: +0.9 to +2.5% instructions at 2 to 16 colours, −0 to −1.3% at 64 and 96 (`results/ir-reuse.txt`).
- **Not built: per-chunk bounds in `search`.** The chunk filter is about 170 M of the search's 540 M instructions on kodim23 and rejects most chunks, but it already decides four lanes in about a dozen vector operations; a box test per chunk would take about ten, plus upkeep in `link` and `remove`, so the most it could save is near nothing (line counts from callgrind on base, kodim23).
- **Not possible as planned: counting grid sizes from the finest up.** The sizes (1, 2, 3, 4, 5, 6, 8, 10, 13, …, 101, 128) don't nest, so a coarse cell's occupancy can't be merged from fine cells; `bsearch` cuts the passes instead.

Every clustering in every run equals base's.

## Re-run

```sh
npm run build                         # and perf-5's make-data.mjs
cd bench/spikes/perf-7
node make-flat.mjs
./build.sh base runs bsearch offer offer2 reuse bsearch+offer2 bsearch+offer2+runs
./ir.sh "base runs" "kodim23 kodim03 kodim14 mosaic" "rgb8" > results/ir-runs.txt
./ir.sh "base runs" "flat" "rgb8 rgb6 oklab8" > results/ir-runs-flat.txt
./ir.sh "base bsearch" "kodim23 kodim03 kodim14 mosaic" "rgb8 rgb6 oklab8" > results/ir-bsearch.txt   # likewise offer, offer2
./ir.sh "base bsearch+offer2 bsearch+offer2+runs" "kodim23 kodim03 kodim14 mosaic" "rgb8 rgb6 oklab8" > results/ir-combined.txt
./map-ir.sh "base reuse" "kodim23 kodim03 kodim14" "2 4 7 16 64 96" "ordered" > results/ir-reuse.txt
source ~/.local/share/emsdk/emsdk_env.sh
for v in base bsearch offer2 runs bsearch+offer2 bsearch+offer2+runs; do ./make-dist.sh $v; done
node time-dist.mjs cluster 11 kodim23,kodim03,kodim14,mosaic,flat rgb8,rgb6,oklab8 base=./build/dist-base bo=./build/dist-bsearch+offer2 bor=./build/dist-bsearch+offer2+runs > results/time-cluster.txt
node time-dist.mjs cluster 15 kodim23,kodim14,mosaic,flat rgb8,rgb6 base=./build/dist-base bsearch=./build/dist-bsearch offer2=./build/dist-offer2 runs=./build/dist-runs > results/time-cluster-each.txt
```

`results/time-cluster.txt` ran at a higher load (2.0 at the start) and shows the combined builds within noise; `results/time-cluster-each.txt` (load 1.0) separates them.
