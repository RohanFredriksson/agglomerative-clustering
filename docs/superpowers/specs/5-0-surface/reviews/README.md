# External review of the 5.0 surface (2026-12-10)

Seven reviewers who saw only `../index.d.ts`, `../worker.d.ts` (and, for the senior engineer, `../examples.ts`): no docs, source, ROADMAP, PRINCIPLES or reasons. Not the project's stewards. Each user wrote their project's library-facing code against the types and type-checked it (`tsc --strict`, `noUncheckedIndexedAccess`). Their reports are in this folder, unedited.

| Reviewer | File | Verdict |
|---|---|---|
| Senior software engineer | `senior-engineer.md` | Coherent, better than most; no blockers, 6 major |
| React palette app | `react.md` | 8/10 |
| Pixel-art dithering tool | `pixel.md` | 8/10 |
| Data scientist (SciPy, scikit-learn) | `science.md` | 8/10 |
| Wrapper-library author | `wrapper.md` | 8/10 |
| Node GIF/PNG service | `node.md` | 7/10 |
| E-ink firmware tool | `eink.md` | 7/10 |

Every user's code compiled on the first or second try; none of their compile errors came from the API. The friction is in meaning, not in the types.

## Strengths they agreed on

- **Cluster once, cut many times, synchronously** (all seven): the slider, the cache and the error curve fall out of it.
- **The same calls on the main entry and on a worker**, with no handles; one adapter served both (senior, wrapper, react, node).
- **Images must say their size**: caught at compile time (all who tried).
- **Storage**: `clustering.bytes` with `new Clustering(bytes)`, checksummed, with a distinct error for a newer version (node, react, wrapper, senior); `Palette.toJSON` round-trips (pixel, eink, wrapper).
- **Errors with a code and an argument**, aborts like `fetch` (node, wrapper, eink, senior).
- **The dither option and its object form** (eink, senior, pixel).

## Fixed in the surface after the review

These were wrong or loose in our declarations, not design choices:

- `examples.ts` 16 used `await using` for a worker that a slider uses after the function returns (senior M6), and the comments said "seven" engine calls where there are six.
- `premultiplied: true` on `'rgb'` compiled: `RawImage` is now one member per format, as in 4.x (senior M5, wrapper; confirmed with `tsc`).
- Clustering options with a palette compiled when held in a variable (excess-property checks only cover literals): the palette forms now take `PaletteOptions` / `PaletteIndexOptions`, where `precision`, `alpha` and `colorSpace` (and `transparent` for `quantize`) are `never` (senior M5, wrapper).
- `Engine` is exported from the main entry, where a wrapper needs it (wrapper, senior).
- `Clustering.formatVersion` (senior, wrapper); `bytes` documented as a copy (senior Q3).
- Comments now state what the docs already say and the types didn't: a supplied palette's order is kept, not deduplicated, transparent entry last (eink, pixel, senior); split order and `k` above `maxColors` (react, science, senior); cut cost (react); `mse` units, its `k - 1` index and `explained`'s formula (science); shares leave out transparent pixels (react); a worker runs one call at a time (node); new codes and names in minor releases, and aborts not being `CodedError`s (wrapper, senior).

## Needs a decision

| # | Finding | Raised by | Options |
|---|---|---|---|
| D1 | **Transparent entry arithmetic.** With a count, `k` includes the transparent entry; with a palette, the entry is added after it, so `getPalette(256)` plus `transparent` gives 257 entries and 16-bit indices, with no type error. | pixel, node, senior | (a) keep the rule (decided 2026-12-10) and say it louder in the docs; (b) `quantizeToIndices` with a palette and `transparent` refuses a palette that would pass 256 entries unless asked (an option); (c) `getPalette(k, { transparent })` cuts one fewer when the clustering has transparent pixels |
| D2 | **Colour space in three places.** Removing mapping `colorSpace` means a palette stored as `palette.bytes` silently matches in RGB; `chooseFrom` has its own `colorSpace` that doesn't follow the clustering's. | senior (M1), eink | (a) keep fix 2 and teach `JSON.stringify(palette)` for storage; (b) put mapping `colorSpace` back as an override (reverses fix 2); (c) keep fix 2, and make `chooseFrom` default to the clustering's space |
| D3 | **Main-thread calls block** unless `signal` or `onProgress` is given, though they return promises. | senior (M2), node | (a) keep, document; (b) slice by default on a browser main thread (measure the cost); (c) an explicit `slice: true` option |
| D4 | **`clustering.toJSON()` throws**, breaking loggers, devtools and framework serialisers that walk state. | senior (M3), wrapper | (a) keep; (b) return a lossless form (base64 bytes) that the constructor takes back, like `Palette` |
| D5 | **`transfer` is per worker**, so reusing an `ImageData` after one call fails. | senior (M4), node | (a) keep; (b) a per-call `transfer` option |
| D6 | **`IndexedImage` must be narrowed** on `indexBits` even for k ≤ 256. | eink, node, senior | (a) keep; (b) overloads that return `Uint8Array` indices when the count is a literal ≤ 256 (types only) |
| D7 | Names: `getClusteringInfo` on a `Clustering` repeats itself; `colors` vs `k` as the parameter name. | senior | (a) keep; (b) `clustering.getInfo()` |

## Requests, not for 5.0's shape

Additive later, or recipes: clustering several frames into one palette (pixel, science: the guides stack frames into one image); hex output (react); the merge tree and cut by distance (science); the error of any palette on an image, to compare with k-means (science); Lloyd refinement (science; ROADMAP); packed 4-bit indices (eink); assigning `chooseFrom`'s picks to slots (eink); greyscale formats and row stride (senior); `Palette.equals` or a hash (wrapper); `onProgress` on `chooseFrom` (senior); a size estimate for a clustering (node, senior).
