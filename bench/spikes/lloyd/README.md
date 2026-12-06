# Spike: k-means (Lloyd) refinement of a cut

Can a palette cut from the Ward tree be improved by a few rounds of k-means, and can that be done while keeping what the library promises about cuts (they nest, come in split order, take well under a millisecond, and have matching swatch weights and an error curve)? The value brief is `docs/superpowers/briefs/2026-12-06-lloyd-refinement-brief.md`. Nothing in `src/`, `dist/`, the tests or the docs changed.

Machine: a cloud container, 4 vCPUs of an Intel Xeon at 2.30 GHz, Node 22.23, Emscripten 6.0.12. The build is this branch's `dist/` (4.x, `master` at 3d91765). All 24 Kodak photos, and the bench's 5 synthetic images where named. Timings are medians; the quality run shared the machine with `nested.mjs` and `oklab.mjs` (which record no times) for part of its run, and `speed.mjs` ran alone (load about 0.9 on 4 cores).

## Summary

- **Refinement helps every image at every size.** Ten rounds of k-means, starting from the cut and run over the swatches of a finer cut (64 per palette entry), lower MSE against the cut on all 24 photos at k = 16, 64 and 256: by 4.5%, 3.4% and 3.4% (geometric means; the least gain on any photo 3.2%, 2.3%, 2.5%). PSNR +0.20, +0.15, +0.15 dB; mean ΔE2000 4.31 to 4.22, 2.56 to 2.52, 1.68 to 1.65. All 5 synthetic images improve too (−2.9%, −3.8%, −3.4%). (`results-quality.txt`)
- **It overtakes the other libraries where they led.** At k = 16, Wu beat the cut on 4 photos and libimagequant on 5; neither beats the refined palette on any photo, at any k. libimagequant's ΔE lead at k = 256 (1.648 against the cut's 1.675) becomes a tie (1.650). On the synthetic set Wu still beats it on 3 of 5 images at k = 64, as it beats the cut.
- **Refining against a finer cut instead of every colour keeps nearly all of the gain.** 64 swatches per entry gives 0.9554 against 0.9524 for every distinct colour at k = 16, 0.9656 against 0.9620 at 64, 0.9659 against 0.9641 at 256; 16 per entry gives about two thirds of the gain (0.64 to 0.71 of it).
- **The palettes can't nest.** A nested sequence of palettes is one tree, so the gain would have to come from a better tree. Two were built and both lose to Ward's (`results-nested.txt`, 24 photos): splitting top-down (best principal-axis cut, then 2-means between the halves) is +1.9%, +2.3% and +3.7% MSE at k = 16, 64, 256; replaying Ward's own splits with each one polished by 2-means is +23%, +49% and +118%, because Ward's later splits were planned for its own halves. So refinement has to be a result of its own, beside the cut, not a replacement for it.
- **Speed.** The recipe in JavaScript takes 0.9 ms at k = 16, 8.8 ms at 64 and 103 ms at 256 (64 swatches per entry; clustering is 60 ms). The same loop compiled to WebAssembly (`lloyd.cpp`, a plain four-wide scan, no index) is 3 to 5 times faster: 0.2, 1.6 and 17.9 ms for the loop alone, against 0.6, 6.9 and 88.5 ms in JavaScript, with the same result (`results-speed.txt`).
- **Colour space: the expected trap isn't one.** On an OKLab clustering, refining in RGB gives a lower ΔE2000 than refining in OKLab at k = 16 and 64 (4.30 against 4.37, 2.497 against 2.502) and slightly higher at 256 (1.592 against 1.578), and both beat the cut (4.46, 2.54, 1.60). What matters is tagging the result: plain bytes are mapped in RGB, which raises ΔE back above the cut's at 64 and 256 (2.566, 1.636) (`results-oklab.txt`).

## Pictures

Looked at (not blind) on the sheets from `pictures.mjs`:
- **The differences are visible, but they read as different more often than as better.** At k = 32 without dither the refined palette keeps texture the cut flattens: kodim21's sea is a flat grey in the cut and textured water refined. At k = 16 it mostly moves where the bands fall; in kodim23 it renders the parrot's head closer but merges the out-of-focus greens into one flat shade (that sheet's "loses most" crop).
- **Dithered, the two are hard to tell apart,** and the numbers agree: the gain shrinks (kodim23 k = 32: MSE 264.6 against 264.5) and on kodim11 at k = 16 it reverses (ΔE2000 5.067 against 5.035, MSE 145.9 against 145.8) (`results-pictures.txt`).

## Files

| file | what |
|---|---|
| `refine-palette.mjs` | The recipe: `refinePalette(clustering, k, { rounds, detail })`, 41 lines for the function, 63 with the OKLab conversions. |
| `quality.mjs` → `results-quality.txt` | Ward cut, the recipe at 16 and 64 swatches per entry and over every colour, Wu and libimagequant; PSNR, ΔE2000, MSE ratio, wins, time. Kodak and synthetic, k = 16, 64, 256. Every palette is scored by the bench's one nearest-colour mapping (`bench/lib/metrics.js`), as in `bench/COMPARISON.md`. |
| `nested.mjs` → `results-nested.txt` | The two nested trees against Ward's cut, with a sanity row (Ward's splits replayed with no polishing: within 0.9% of the cut on every photo, from rounding the means instead of flooring them). |
| `oklab.mjs` → `results-oklab.txt` | An OKLab clustering refined in OKLab, in RGB, and the OKLab result passed untagged, mapped by `quantizeWithPalette`. |
| `lloyd.cpp`, `build.sh` | The loop in C++, built to WebAssembly with `-O3 -msimd128` into `build/` (gitignored). |
| `speed.mjs` → `results-speed.txt` | `getSwatches`, the JavaScript loop and the WebAssembly loop, timed apart. |
| `pictures.mjs` → `pictures/` (gitignored), `results-pictures.txt` | Side-by-side sheets: original, cut, refined, mapped by `quantizeWithPalette`, without and with `dither: true`, for kodim23, kodim22 (the largest gains at k = 16), kodim21 (typical) and kodim11 (the smallest). Per photo and k (16, 32), two crops at 2x: where refinement lowers the error most and where it raises it most, chosen on the undithered output. Plus the full frame at k = 16. About 6 s. |

## Re-run

```sh
npm run build
source ~/.local/share/emsdk/emsdk_env.sh && bench/spikes/lloyd/build.sh
node bench/spikes/lloyd/quality.mjs > bench/spikes/lloyd/results-quality.txt   # about 5 minutes
node bench/spikes/lloyd/nested.mjs  > bench/spikes/lloyd/results-nested.txt    # about 3 minutes
node bench/spikes/lloyd/oklab.mjs   > bench/spikes/lloyd/results-oklab.txt
node bench/spikes/lloyd/speed.mjs   > bench/spikes/lloyd/results-speed.txt     # alone on the machine
node bench/spikes/lloyd/pictures.mjs > bench/spikes/lloyd/results-pictures.txt
```

The Kodak photos are downloaded into `fixtures/images/` on first use (see `CLAUDE.md` for a proxy).

## Not measured

- A built-in's real cost: the loop in `src/` would also walk the clustering's records for the swatches instead of `getSwatches`, could use the mapping's `PaletteIndex` or `KDTree` instead of a full scan (likely much faster at k = 256), and adds some WebAssembly size; none of that was built.
- Dithered output, `precision` below 8 through the bench (an earlier check on 16 photos at `precision: 6`: refining from the clustering's grouped colours gave −3.4% and −3.5% MSE at k = 16 and 64, against −3.5% and −4.1% from the image's own colours), alpha-weighted images.
- A blind comparison: the pictures below were looked at with their labels.
