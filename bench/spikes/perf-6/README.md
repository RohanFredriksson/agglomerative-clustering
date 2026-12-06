# Perf spike 6: palette scans for error diffusion, the recipe table, build flags

Base: master at e8bf9ed (4.3.3 unreleased, with perf-5's sort, checksum and packed scan); its WebAssembly is byte-identical to `dist/clustering.wasm` (93,647 bytes). Every variant is a patch in `variants/` over a copy of `src/` (`build.sh`); nothing in `src/` changed. Same machine, tools and images as perf-5 (`data` links to perf-5's: three Kodak photos and the 3072 x 3072 mosaic of all 24).

## Summary

- **Floyd–Steinberg and Atkinson with at most 8 colours (`fs8`): 7 to 28% faster, byte-identical.** With a palette of at most 8 RGB colours, each target is matched by one scan over two groups of four, with perf-5's packed key (`distance << 7 | position`), instead of the memo and the palette index. WebAssembly, 11 runs, median: at 8 colours Floyd–Steinberg takes 18 to 27% less time on the photos and 13% less on the mosaic, Atkinson 24 to 28% less; at 4 colours 7 to 8% and 18 to 22% (`results/time-map-k8.txt`, `results/time-map-k4.txt`). At 16 colours, where it doesn't apply, every row is within ±3.2%, noise (`results/time-map-k16.txt`). Instructions agree in direction, smaller in size: −1 to −11% at 2 to 8 colours, +0.5 to +0.8% (one branch per pixel) at 16 and 64 (`results/ir-map-fs8.txt`). `.wasm` +1,178 bytes (+394 gzipped). Small palettes are the fixed ones: black and white, grey levels, e-ink's 7 inks.
- **Not cleared, the ordered recipe table (`noclear`): 2 to 5% faster ordered dithering on the photos, byte-identical.** The table (8 MB up to 16 steps) was a `std::vector`, zeroed on every call; a slot is only read after its key says it was written, so it is now allocated uncleared. Ordered on the Kodak photos −1.7 to −5.1% at 4, 8 and 16 colours; on the mosaic, where the fixed cost is spread over 9.4 MP, between −2.3% and +2.9% (noise). Instructions −0.6 to −5.3% (`results/ir-map.txt`). `.wasm` +31 bytes.
- **Together (`fs8+noclear`)**: the two add up as expected (`both` columns). Every output in every run is identical to base's.
- **Tried and dropped:**
  - **A scan for every palette up to 96 colours in Floyd–Steinberg and Atkinson (`fsscan`, through the memo; `fsdirect`, without it).** The palette index's cells list only a few candidates, so a full scan wins only at 4 colours and loses from 16 (+2 to +12%) and badly at 64 and 96 (+55 to +185% instructions). Moving the scan out of the ordered block also cost ordered and undithered 1 to 3% (`results/ir-map.txt`).
  - **Build flags** (`results/time-cluster-flags.txt`, clustering, 7 runs): `-fno-rtti` gives a byte-identical `.wasm`; `-fno-exceptions` (+8.6 KB), `-flto` (+4.1 KB), `wasm-opt -O4` (+196 bytes) and `-O3 --converge` (−50 bytes) all move timings by −6% to +6% in no consistent direction, within this machine's noise.

## Re-run

```sh
npm run build                         # and perf-5's make-data.mjs, for the images
cd bench/spikes/perf-6
./build.sh base fsscan fsscan+fsdirect noclear fs8
./map-ir.sh "base fsscan fsscan+fsdirect noclear" "kodim23 kodim03 kodim14" "4 16 64 96 256" "none fs atkinson ordered" > results/ir-map.txt
./map-ir.sh "base fs8" "kodim23 kodim03 kodim14" "2 4 7 8 16 64" "none fs atkinson ordered" > results/ir-map-fs8.txt
source ~/.local/share/emsdk/emsdk_env.sh
for v in base fs8 noclear fs8+noclear base@noexc base@nortti base@lto base@o4 base@converge; do ./make-dist.sh $v; done
node time-dist.mjs cluster 7 kodim23,kodim03,kodim14,mosaic rgb8,rgb6,oklab8 base=./build/dist-base noexc=./build/dist-base@noexc lto=./build/dist-base@lto o4=./build/dist-base@o4 converge=./build/dist-base@converge > results/time-cluster-flags.txt
for K in 4 8 16; do K=$K node time-dist.mjs map 11 kodim23,kodim03,kodim14,mosaic fs,atkinson,ordered,none base=./build/dist-base fs8=./build/dist-fs8 noclear=./build/dist-noclear both=./build/dist-fs8+noclear > results/time-map-k$K.txt; done
```

`build.sh` names: `+`-joined patches, then optionally `@` and `+`-joined flag sets (`noexc`, `nortti`, `lto`, `o4`, `converge`). `map-ir.sh` runs `mapdriver.cpp` (perf-3's) under callgrind with one palette per image and k for every variant. `time-dist.mjs` (perf-4's) takes `K` from the environment in `map` mode.
