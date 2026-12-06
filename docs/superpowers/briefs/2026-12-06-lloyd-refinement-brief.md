# Value brief: refining a cut with k-means

## Who asked

The maintainer, 2026-12-05: "i'm curious are there any ways we can improve the performance of this library whether that be better accuracy and noise reduction or speed can you investigate". After the first measurement: "is there any way to make this work with faster cutting? and maintain those promises i've made", then "yes put it in a spike and draft the brief". No user or issue has asked. The use case is the README's own (a palette for a photo, a GIF or PNG at up to 256 colours), with more accuracy; the maintainer's request with it passes PRINCIPLES test 2.

## The symptom

"pngquant / Wu gives a better 16-colour palette on this photo", "the palette is close but a little off", "can the palette get closer to the image?". At k = 16 Wu beats this library's palette on 4 of the 24 Kodak photos and libimagequant on 5, by up to 4.2% MSE, and libimagequant leads on mean ΔE2000 at k = 256 (`bench/COMPARISON.md`). The cause is that a cut of a Ward tree is greedy: each merge was the cheapest at its time and none is revisited, so a cut is near the best k-colour palette, not at it. k-means (Lloyd's algorithm: give each colour to its nearest entry, move each entry to its colours' weighted mean, repeat) can only lower the error from there.

## The best recipe

`refinePalette(clustering, k, { rounds = 10, detail = 64 })` in `bench/spikes/lloyd/refine-palette.mjs`, built and measured through `dist/`: cut the clustering at `k`, take the swatches of a finer cut (`detail` per entry, so 1,024 at k = 16 and 16,384 at k = 256) as a weighted stand-in for the image's colours, run k-means from the cut, and return `new Palette(bytes, colorSpace)`. It needs only the clustering, not the image. 41 lines for the function; 63 with the OKLab conversions, which turn out to be optional (below).<!-- bench/spikes/lloyd/refine-palette.mjs -->

Quality, 24 Kodak photos, every palette scored by the bench's one nearest-colour mapping<!-- bench/spikes/lloyd/quality.mjs → results-quality.txt -->:

| k | palette | PSNR dB | ΔE2000 | MSE vs cut (worst photo) | photos where Wu / libimagequant beat it | ms |
|---|---|---|---|---|---|---|
| 16 | cut | 29.98 | 4.312 | 1 | 4 / 5 | 0.0 |
| 16 | **recipe** | **30.18** | **4.221** | **0.955 (0.968)** | **0 / 0** | 0.9 |
| 64 | cut | 35.72 | 2.557 | 1 | 0 / 0 | 0.1 |
| 64 | **recipe** | **35.87** | **2.524** | **0.966 (0.977)** | 0 / 0 | 8.8 |
| 256 | cut | 40.49 | 1.675 | 1 | 0 / 0 | 0.1 |
| 256 | **recipe** | **40.64** | **1.650** | **0.966 (0.976)** | 0 / 0 | 103 |
| 256 | libimagequant | 39.99 | 1.648 | 1.122 | – | 109 |

- **Every image improves:** all 24 photos at every k, and all 5 synthetic images (−2.9%, −3.8%, −3.4% MSE at 16, 64, 256). Refining against every distinct colour instead gains little more (0.952, 0.962, 0.964) at 30 to 220 ms.
- **Clustering takes 60 ms** per photo on the same machine, so the recipe adds 1.5%, 15% and 170% of that at k = 16, 64 and 256.<!-- bench/spikes/lloyd/speed.mjs → results-speed.txt -->
- **Traps:**
  - Returning plain bytes instead of a `Palette` tagged with the clustering's colour space: an OKLab clustering's refined palette is then mapped in RGB, and its ΔE2000 rises above the unrefined cut's at k = 64 and 256 (2.566 and 1.636 against 2.541 and 1.602).<!-- bench/spikes/lloyd/oklab.mjs → results-oklab.txt -->
  - Taking the refined palette for a cut: it doesn't nest with other sizes, and its order is the cut's, not a split order. The cut's swatch weights and `getClusteringInfo().mse` no longer describe it.
  - Choosing `detail`: 16 per entry keeps about two thirds of the gain, every colour costs 2 to 35 times more for 5 to 10% more gain.
  - Not a trap after all: refining an OKLab clustering in RGB. It gives a lower ΔE2000 than refining in OKLab at k = 16 and 64 (4.30 and 2.497 against 4.37 and 2.502), slightly higher at 256 (1.592 against 1.578), and both beat the cut. So a recipe can stay RGB-only, under 40 lines.

## What a built-in adds over it

- **Quality: nothing.** A built-in runs the same algorithm. It can't keep nesting either: a nested sequence of palettes is one tree, and both trees built to beat Ward's lost (top-down splitting +1.9% to +3.7% MSE; Ward's splits each polished by 2-means +23% to +118%).<!-- bench/spikes/lloyd/nested.mjs → results-nested.txt --> So whatever is built is a result beside the cut, never a change to it, and the cut's promises (nesting, split order, sub-millisecond, swatches and error curve) stay exactly as they are.
- **Speed:** the loop compiled to WebAssembly (four-wide scan, no index) is 3 to 5 times faster with the same result: 0.2, 1.6 and 17.9 ms for the loop at k = 16, 64 and 256, against 0.6, 6.9 and 88.5 ms in JavaScript. A built-in would also skip `getSwatches` (0.2 to 3.4 ms) by walking the records itself, and could use the mapping's palette index. This matters at k = 256 (about 20 ms instead of 103, beside 60 ms of clustering); at k ≤ 64 the recipe is already under 10 ms.
- **Convenience and traps removed:** the tag is right by construction; refined swatches could come with their own weights (the last round assigns every colour); one-shot users (`quantize(image, 16)`) would not need to switch to `buildClustering` + recipe + `quantizeWithPalette`; the worker entry would refine in the worker, where the recipe runs on the calling thread unless the user also moves it.
- **Costs:**
  - A new shape kept for the major version. It can't be an option of `getPalette` or `getSwatches`: `get…` is a read (PRINCIPLES "`get…` means a read"), and those promise nesting. So it is a method and handle method with a verb name, or an option on the one-shot `buildPalette`, `buildSwatches`, `quantize` and `quantizeToIndices` (which promise no nesting), or both. The spec would choose.
  - Rules users must learn: a refined palette doesn't nest, keeps the cut's order but not its split order (a second kind of palette, beside `chooseFrom`'s, that isn't in split order: PRINCIPLES "Palettes are flat, opaque RGB bytes in split order"), and its weights differ from the cut's.
  - The charter: "One job: exact Ward colour quantization". The tree stays exact Ward; a refined palette is not a cut of it. This is the first output that isn't.
  - WebAssembly size (not measured; the loop is small, an index reuse smaller still), tests, docs, types, worker routing.

Against that, the recipe costs every user who wants the better palette under 40 lines of k-means, a `detail` choice and the tag trap, and 5 times the time at k = 256. The gain is consistent (every image, every size) but small per image: 0.15 to 0.2 dB, 0.03 to 0.09 ΔE2000. Side-by-side pictures (four photos spanning the range of gains, k = 16 and 32, with and without dithering, each with the crop where refinement gains most and the one where it loses most) show visible but mixed differences: at k = 32 undithered the refined palette restores texture the cut flattens (kodim21's sea), at k = 16 it moves band edges and can merge neighbouring shades into one (kodim23's background greens), and dithered the two are hard to tell apart. Dithered, the gain mostly shrinks, and on kodim11 at k = 16 it reverses (ΔE2000 5.067 against the cut's 5.035). No one was shown them blind.<!-- bench/spikes/lloyd/pictures.mjs → results-pictures.txt -->

## Recommendation

**Build, narrowly, if the maintainer values closing the gap with Wu and libimagequant; otherwise recipe.** The case for building is that the gain is free of exceptions (no image got worse), it is what "better accuracy" asked for, and the recipe is past the 25-line mark with a trap. The case for a recipe is that the gain is small per image, the recipe is fast enough below k = 256, and a built-in adds a second kind of palette to explain. Either way:
- the cut stays as it is (nesting, split order, sub-millisecond), and nothing refines by default in 4.x (that would change every palette and `test/golden.json`; at most a 5.0 question);
- `refinePalette` (RGB, tagged) goes into the guides if the answer is recipe, tested in `test/recipes.test.js`, and the nested trees go under ROADMAP "Considered" with their numbers.

The maintainer decides.

**Decision (2026-12-06): wait.** The maintainer couldn't see the difference in the pictures. Both reviewers said recipe now, build only if the gain proves visible (`scope-steward`: the charter's "palettes nest" and test 4's "worth that cost on its own" aren't met by a gain no one has seen; `user-advocate`: a guide section must be findable to be worth it, and the biggest trap is reading the cut's weights or `mse` as the refined palette's). Recorded under ROADMAP "Later, if asked for" (refining a cut) and "Considered" (a better tree, so refined palettes still nest).
