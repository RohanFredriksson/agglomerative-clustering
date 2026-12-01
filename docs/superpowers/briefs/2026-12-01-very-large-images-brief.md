# Value brief: very large images

Date: 2026-12-01. For ROADMAP "Larger, later": "**Very large images.** Memory is capped at 2 GB, and partly transparent images above about 16.8 MP have their weights scaled down. Streaming the histogram in chunks would remove both limits."

All numbers are from `bench/spikes/very-large/` (scripts and `results/`), through `dist/` at 4.3.2, Node 22, 4 cores and 15 GB RAM. No real photo over 24 MP could be fetched here (Wikimedia is blocked), so the large images are Kodak mosaics, made strip by strip (`lib.mjs`):
- `mosaic`: the 24 photos tiled, 0.29 M colours however large, like an ordinary photo's 0.15 to 0.35 M;
- `varied`: each tile's channels permuted and inverted, 2.6 M colours at 101 MP, a colour-rich photo;
- `alpha`: `mosaic` with an alpha ramp in every tile;
- `shifted`: tiles shifted in colour mod 256 (as `wasm-size/limits.mjs`), used for limits only, since its wrapped colours make edges no photo has.

## Who asked

The maintainer, 2026-12-01: "let's look at the very large images brief", choosing it from the roadmap when I said nothing else was queued. No use case or user came with it. No issue, discussion or exploratory-round agent has hit either limit. Test 2 is weak here: the request is to explore, not to serve someone.

## The symptom

"`out-of-memory` on a big panorama / scan / map", "it says try `precision: 6` and that fails too", "how do I get a palette of a gigapixel image". And, unseen, "the palette of a large translucent image changes when I add a copy of it". Who has images like this: gigapixel panoramas, scanned maps and artwork, microscopy and satellite tiles. These are mostly Node users decoding with sharp/libvips, since browsers cap a canvas well below 480 MP.

## The limits today, measured

| Image | Result | Where (`results/`) |
|---|---|---|
| `mosaic`, 101 / 208 / 352 / 484 MP | ok: 3.4 / 6.2 / 9.1 / 14.3 s, peak RSS 1.4 / 2.5 / 4.2 / 5.6 GB | `limits.txt` |
| `mosaic`, 531 MP (1.98 GiB) | `out-of-memory` up front, as documented | `limits.txt` |
| `alpha`, 484 MP | ok, 13.1 s | `limits.txt` |
| `varied`, 101 MP (2.6 M colours) | ok, 81 s, 2.0 GB | `limits-varied.txt` |
| `varied`, 352 MP; 484 MP; 484 MP at `precision: 6` | `out-of-memory` (after 117, 23 and 22 s) | `limits-varied.txt` |
| `shifted`, 352 MP; 484 MP at `precision: 6` | `out-of-memory` (after 99 and 21 s) | `limits.txt` |
| `shifted`, 352 MP at `precision: 6` | ok, 18.5 s, 4.3 GB | `limits.txt` |

So there are three limits, and the docs describe one:
1. **Pixel bytes** (documented): about 1.9 GB, 480 MP of RGBA. The pixels sit in the WebAssembly heap for the whole call.
2. **Pixels plus colours** (not documented): a colour-rich image fails far below that. `varied` worked at 101 MP and failed at 352. `precision: 6` rescues it at 352 MP (`shifted`: 18.5 s), but not at 484 MP, because the colours are counted at 8 bits before they are grouped, beside 1.8 GB of pixels. Yet the `out-of-memory` message suggests `precision: 6` for every full-precision call, a long run wasted at that size.
3. **Translucent weights** (documented as "above about 16.8 MP"). It applies only to images with some partly transparent pixel (fully opaque and binary-alpha images count whole pixels, exact up to 2³¹ − 1 pixels), and starts when their summed alpha passes 2³¹ − 1 in 1/255 of a pixel: 8.4 MP when nearly all pixels are opaque, 16.8 MP at half alpha. Measured against an exact reference (B = A repeated 3 times; the control, repeated twice with no shift, gives 255 of 255 identical palettes), the shift changes every palette from k = 2 to 256. Their MSE is +0.85% on average, from −10% to +13% (`shift.txt`). Repeating 8 times shifts by 2 bits exactly, so nothing changes there. Ward's hierarchy follows small weight changes all the way to k = 2. The change is real but direction-free, and nobody has noticed it.

Peak memory is also high: 5.6 GB at 484 MP, because the caller's array and the heap copy both hold the pixels.

## The best recipe

**R1, downscale for the palette, then map in strips (what `docs/performance.md` says today).** Downscaled here with a box filter by a whole factor (in `recipe.mjs`); sharp's default kernel would give somewhat different colours. Measured at 101 MP against the exact palette (MSE of mapping the full image, `down.txt`):

| Downscaled to | `mosaic`, k = 4 / 16 / 64 / 256 | `varied`, k = 4 / 16 / 64 / 256 |
|---|---|---|
| 0.25 MP | +1.7 / +1.3 / +4.8 / +13.7% | +4.1 / +2.3 / +1.6 / +4.2% |
| 1 MP | +7.2 / +0.8 / +4.8 / +6.4% | +0.5 / +0.9 / −0.7 / +1.5% |
| 4 MP | +0.4 / +2.1 / +0.4 / +3.2% | +7.5 / −0.6 / −0.9 / +1.4% |
| 11 MP | −1.6 / +1.5 / +0.1 / +2.0% | +0.7 / 0.0 / −0.9 / +0.5% |

From about 4 MP up, this is within a few percent of exact, about as close as the library's own translucent shift (above). It's also well under a second to 7 s to cluster, instead of failing. (`shifted` lost 23 to 80% here, but its mod-256 wraps make edges that averaging blurs into new colours. `varied`, without wraps, doesn't. So that number reflects the test image, not photos.) Its cost is a downscaler: users at this size already have one (sharp/libvips decode the file a region at a time).

Mapping in strips with `quantizeWithPalette` (`strips.txt`, 25 MP, 16 colours):
- **Undithered: identical to one call**, with any strip height.
- **Ordered: identical** when strips are a multiple of 8 rows. With 501-row strips, 37% of pixels differ, because the 8×8 Bayer matrix restarts in each strip. (500 rows happened to match, since rows 4 apart pick the same entry at 16 steps or fewer.) This trap is undocumented.
- **Floyd–Steinberg and Atkinson: 26% and 6–12% of pixels differ.** Each strip starts with no carried error, and serpentine diffusion then goes its own way down the strip. Over the whole image that is a different pattern of the same quality: per-pixel error against the source is 447 against 453 for Floyd–Steinberg in one call, and 214.3 against 214.4 for Atkinson (`strips-mse.txt`). But each strip's first rows are barely dithered. Their per-pixel error is 178 against 555 in one call for Floyd–Steinberg (130 against 153 for Atkinson), meaning closer to plain nearest-colour. So a band of a few undithered rows sits at every strip edge: the faint seam the ROADMAP already notes. Nothing outside the library can carry the error across strips. Overlapping strips (dithering a few rows above each strip and discarding them) would hide the seam; that is untested here.

**R2, an exact-weight recipe (`recipe.js`, 30 lines).** Count every colour's summed alpha in JS over strips (`Float64Array(2²⁴)` and a first-seen order, 192 MB). Then cluster a small image that carries the same weights: each colour as whole opaque pixels plus one translucent pixel for the rest, scaled to the library's 2³¹ − 1 limit.
- **Exact below that limit:** 255 of 255 palettes are identical to a direct call at 6 MP, opaque, translucent, `precision: 6` and OKLab (`exact.txt`).
- **Rounded above it,** like the library's own shift. At 25 MP the palettes differ from direct by −0.41% (`mosaic`), −0.03% (`varied`) and +0.51% (`alpha`) on average, ranging from −10% to +12%.
- **No limit but colours:** a 1,074 MP `mosaic` clusters in 30 s with 0.36 GB peak RSS. That's under a tenth of what a direct call needs at 484 MP, because it never holds the image. `varied` at 1,074 MP, 2.8 M colours: 122 s, 1.0 GB (`over-varied.txt`). `shifted` at 1,074 MP, 3.2 M colours: 131 s, 1.1 GB (`over.txt`).
- **Its traps:** it encodes internals (the weight unit, the 2³¹ − 1 limit, `alpha: 'weight'`'s rules), it must not be given `transparent` or `alpha`, and it is exact only where it isn't needed. A guide recipe that depends on undocumented internals breaks quietly when they change. So R2 shows what a built-in could do; it isn't something to publish.

## What a built-in adds over it

The built-in would be **B1, a chunked scan with no API change**: copy the pixels into the heap 64 K pixels at a time during the scan (the scan stage already works in those units; only the histogram stays), and map in chunks the same way.
- **Limits:** it removes limit 1 for any image JS can hold (Node's `buffer.constants.MAX_LENGTH` is 2⁵³ − 1; 1.98 GiB was allocated here) and limit 2 up to the whole RGB cube. 64 MP of all-distinct colours (16.7 M) already fits beside 256 MB of pixels (`wasm-size/results-limits.txt`). It lowers peak memory by the heap copy of the pixels (about 1.8 of the 5.6 GB at 484 MP).
- **Quality:** none over R1 at 4 MP or more for a palette. Within limits, every output stays byte-identical, since only where the pixels sit changes. Dithered full-size mapping is the one thing no recipe can do exactly: error diffusion would carry across chunks inside the library.
- **Exact weights above the shift** need 64-bit grid counts: grid memory and speed paid by every image, for a change that measures as noise. Not proposed.
- **Costs:** C++ to feed the scan in pieces (a `clustering_job_feed`-style export) and to map from a cursor over chunks. WebAssembly growth not measured (a guess: around 1 KB, like 4.3.1's progress change). JS changes in `call` and the sliced paths, tests at 2+ GB (slow in CI, and the `asan` job can't run them), and documented limits that change. No new names or options (test 5 is passed by construction).
- **B2, a streaming input (rows as an iterable),** would let a decoder feed rows without the whole image in JS. It's a new input shape on every function, needs a cold read and a spec, and has no asker. Not proposed.

Weighing them: for a palette, R1 is short, documented, as good as exact within the noise of the library's own rounding, and much faster. B1's real gains are dithered full-size output over 480 MP (or over about 100 MP for colour-rich images), plus lower memory. Both matter only to users nobody has heard from.

## Recommendation

**Wait** on the built-in: record it under "Later, if asked for" with B1 as its shape, reopened by any user or round that hits `out-of-memory` on a large image they need at full size, especially with dithering. **Fix the docs now** (not a new capability, so no brief needed for it):
- `docs/performance.md` "Large images": colour-rich images run out far below 480 MP (`varied`: 101 MP ok, 352 MP not), and `precision: 6` doesn't help with that. Add the measured downscale numbers in place of "a few megapixels give as good a palette". For strips: multiples of 8 rows for ordered dithering, and error diffusion that restarts per strip.
- The `out-of-memory` message: it can't know at the failure whether colours or pixels ran it out, so for any input over about 256 MB lead with scaling down (and mapping in strips), and offer `precision: 6` only while the pixels are under about 1.5 GB (it worked at 1.31 GB and failed at 1.80 GB). A CHANGELOG line; check the text isn't promised in `docs/api.md` or tests.
- The "~16.8 MP" in `src/clustering.cpp`, CLAUDE.md, the ROADMAP and `docs/` (all in one change): the shift starts at a summed alpha of (2³¹ − 1) / 255 pixels, 8.4 MP of a mostly opaque image with some translucent pixels, and its effect is the measured one (palettes change from k = 2, MSE +0.85% on average, either way; `shift.txt`), not a quality loss.
- Every new figure gets its source comment, and says it was measured on Kodak mosaics.

**Decided 2026-12-01 by the maintainer: wait, and fix the docs** ("let's do what you recommend"). The built-in is recorded under ROADMAP "Later, if asked for".

**Reviewed (2026-12-01):**
- **`scope-steward`: wait.** Test 2 fails ("A feature nobody asked for is not added"; the maintainer's request came with no use case). Test 4 is unmeasured for B1. R2 stays evidence only: over the recipe length, needs internals, easy to copy wrong. The docs fixes are in scope, with these points:
  - The `out-of-memory` rule may not be implementable from the failure site. I took the simpler rule above.
  - The 16.8 MP wording must not imply opaque images shift. Reworded above.
  - Name the downscaler. Done: a box filter.
  - Every figure needs a source comment and should say it comes from mosaics.
- **`user-advocate`: wait; R1 serves the palette.** The cheapest real harm is the `precision: 6` advice, which wastes a long run on a colour-rich image before the user downscales. Its additions for the docs:
  - Say how to downscale: area/box average, 4 MP or more.
  - The multiple-of-8 rule for ordered strips.
  - Whether dithered strips look worse. Measured since: same overall error, a band of barely dithered rows at each strip edge.
  - Document the pixels-plus-colours limit.
  - It also notes the mosaics are not scans, maps or panoramas: the honest limit of this evidence.
