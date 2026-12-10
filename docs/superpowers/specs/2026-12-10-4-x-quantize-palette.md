# 4.x: `quantize` and `quantizeToIndices` take a palette

Decided by the maintainer on 2026-12-10, after the 5.0 API review. It is the one exception to the "no new API in 4.x" of the 5.0 decisions (PRINCIPLES "Settled decisions", ROADMAP "5.0"), made because `…WithPalette` is the only 5.0 removal with no 4.x replacement (`2026-12-10-5-0-api-review.html`, "What 4.x can deprecate"). No value brief: this adds no capability, only a second spelling of an existing call, so that the 5.0 removal of the `…WithPalette` functions has a 4.x replacement to point at (stability.md: deprecated first, working until the next major).

## Change (a 4.x minor, 4.4.0)

- `quantize(image, k | palette, options?)` and `quantizeToIndices(image, k | palette, options?)`, on the main entry, on a worker from `createWorker()`, and as the shared-worker functions of `agglomerative-clustering/worker`.
- **Which form:** a number is a colour count, as now. A `Uint8Array`, `Uint8ClampedArray` or plain array is a palette, read and checked exactly as `quantizeWithPalette` reads it (a `Palette`, or flat RGB bytes; a clustering gets the existing "this is a clustering" error). Anything else is the existing `Invalid k` error, which now also says a palette is accepted.
- **With a palette, the call is `quantizeWithPalette` / `quantizeToIndicesWithPalette`:** the same options (`colorSpace`, `dither`, `width`, `signal`, `onProgress`, and `transparent` for indexed output), defaults, errors (argument `'palette'`), output and transparent entry (added after the palette). Clustering options (`precision`, `alpha`, and `transparent` on `quantize`) are refused as unknown options, as `quantizeWithPalette` refuses them now, with a hint that they apply only when the image is clustered.
- **Deprecated:** `quantizeWithPalette` and `quantizeToIndicesWithPalette` (both entries, and the worker's methods of those names) are marked `@deprecated` in the types and the docs, pointing at `quantize(image, palette)`; they keep working through 4.x and go in 5.0 (ROADMAP "5.0"). No warning (PRINCIPLES: warnings only bridge to an error).
- **Not changed:** `Clustering.quantize(image, k)` and the handle methods (`handle.quantize(k)`, `handle.quantizeWithPalette(palette)`): handles go in 5.0 as a whole, a separate deprecation once the 5.0 engine shape has a 4.x equivalent.
- TypeScript: one overload each with `PaletteLike` as the second argument and the mapping options type, so `precision` with a palette doesn't compile.

## Why now, and not only in 5.0

Every earlier removal had its replacement in the line before (3.4 `build…`, 3.8 `worker.load`). Without this, the `…WithPalette` deprecation could only say "renamed in 5.0". Code written to the new form is the 5.0 call.

## Cost

About 20 lines of JavaScript (a branch to the existing functions, an error message), two overloads per entry, the docs entries, tests and a CHANGELOG entry. No C++ or `.wasm` change. 4.x `quantize` gains a second argument form while `…WithPalette` is still there (deprecated): the inventory's "three argument lists" finding stays until 5.0.

## Review (2026-12-10)

`api-steward`, `roadmap-steward` and `scope-steward`: all "fits with changes". Taken in:

- The ROADMAP and PRINCIPLES lines saying "no new API in 4.x" name this exception, the ROADMAP's open question is answered, and the API review's "What 4.x can deprecate" row is updated (roadmap, scope).
- A third overload taking `number | PaletteLike`, with only the options both forms take, so a wrapper typed with the union compiles; and the worker's `quantize` and `quantizeToIndices` typed with all three, so the shared-worker functions follow (api).
- The branch tests typed arrays by tag (`isUint8Array`), not `instanceof` (api). Anything that is not a number, typed array or plain array, a numeric string included, gets the `k` error, which now mentions a palette; a number that isn't a count doesn't (api).
- Tests: a clustering as the second argument, the clustering options refused with a palette, errors identical on all three entry points, and the palette copied before the call returns (`test/quantize-palette.test.js`); consumer type tests in `test/types/` (api, scope).
- `@deprecated` text names the replacement call; doc comments, the README, guides, demo and API reference use the new form; the CHANGELOG says the form is the 5.0 call and the deprecation has no warning (api, roadmap).
- The ROADMAP records that 5.0 keeps the palette form's option errors and drops its `colorSpace`, and what happens to the handles (roadmap, api).

Handles: all three agree they stay unchanged in 4.4.0; api asked for their deprecation to be dated rather than left open, and the ROADMAP now ties it to a 4.x release with a replacement, or else a note in the 4.x docs that 5.0 removes them.
