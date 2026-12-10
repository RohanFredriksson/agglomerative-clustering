# React/TS evaluation of the 5.0 surface
Code: /tmp/claude-0/s/034422429527/scratchpad/review/react/app.ts (compiles clean first try, 0 errors).

## Guesses from names
- buildClustering: heavy step, returns a reusable tree. buildPalette: one-shot top-k palette. quantize: returns reduced image. quantizeToIndices: GIF/PNG8 output (not needed). chooseFrom: pick from a fixed palette (not my case). Swatches: colour + share, which is exactly my "dominant colours with %".
- Looked first at: buildClustering + Clustering.getSwatches(k) (slider = cheap re-cut), quantize(image, palette) for the preview, Clustering.bytes for storage. Worker entry for no-freeze.

## Friction (none were compile errors)
1. Clustering.getSwatches/getPalette are described as synchronous JS on any thread. Is a k=2..32 cut cheap enough to run on every slider tick on the main thread? Types don't say. I assumed yes.
2. getSwatches(k) with k > maxColors: no stated behaviour (throw? clamp?). I wrote Math.min(k, c.maxColors) defensively. "at most k colours" on getPalette hints at clamping, but getSwatches has no such note.
3. No hex helper; Palette.bytes flat RGB means I hand-wrote toHex. Minor, but every consumer for CSS vars will do this.
4. Swatches order: unclear whether sorted by share. For a "dominant colours" list I'd want descending; "split order" is mentioned only for getPalette. I'd sort defensively.
5. Preview: quantize(image, palette) needs the original ImageData after reload, but only the clustering is storable. I must persist the image myself (or re-upload). Natural, but the library gives no hint.
6. ImageResult<ImageData> is PlatformImageData; fine, but pasting to canvas needs ImageData, which I got.
7. Worker transfer: default copies the image on each slider-driven quantize call (large photo). `transfer: true` would detach my ImageData buffer, so I can't reuse it. No guidance; I left default. Downscaling first is the real answer, undocumented in types.
8. Stale slider calls: signal exists, so I pass an AbortSignal per call. Aborted promise rejects with signal.reason; I'd need to filter AbortError. OK.
9. Palette(saved) constructor takes structured clone; typed as {bytes: ArrayLike, colorSpace}. Fine.

## Liked
- One-shot cluster then cheap re-cut is the right shape for a slider; Swatches.shares sums to 1 is exactly what I need.
- Clustering.bytes is a plain Uint8Array: IndexedDB stores it directly, and new Clustering(bytes) validates and throws a coded error. toJSON throwing prevents silently stringifying into localStorage garbage (good, but would bite a naive dev at runtime, not compile time).
- Same engine signature on worker and main; `await using` support.
- Required width/height catches mistakes at compile time.

## Missing
- Hex / CSS colour output helper; sort-by-share option.
- Guidance on image size / downscaling for responsiveness.
- A way to know cost of getSwatches(k) so I can decide main thread vs worker (worker has no read calls, so I can't offload them if slow).

## Ambiguities
- Does new Clustering(bytes) after IndexedDB round trip accept a Uint8Array view with offset? Likely.
- Does the Clustering returned from the worker work on the main thread (class identity across the worker import vs main entry)? I imported Clustering from the worker entry, which re-exports the main one; I assume instanceof holds and the object is built from a structured clone transparently.
- Whether quantize with a palette from a clustering using oklab maps in oklab (palette carries colorSpace, so yes presumably).
- Whether Swatches.weights alpha-weighting means percentages for transparent PNGs exclude transparent area.

## Rating: 8/10. Small, obvious surface; the slider/persist use case falls out naturally; docs gaps are on cost, ordering and clamping rather than shape.
