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

## Decisions (by the maintainer, 2026-12-10)

The recommendation on each, taken:

- **D1 keep:** a count includes the transparent entry, a palette gets it after its colours. The docs say it where `transparent` and `quantizeToIndices` are described, with the GIF example cutting 255.
- **D2 keep fix 2:** no `colorSpace` when mapping. The docs teach `JSON.stringify(palette)` (or `bytes` with `colorSpace`) for storing a palette; `chooseFrom` keeps its own scoring space, default RGB (measured in 3.8).
- **D3 change:** on a browser main thread every call slices (about 10 ms slices); workers and Node run in one go unless given `signal` or `onProgress`. Decided after the cost was brought down (below).
- **D4 change:** `clustering.toJSON()` returns `{ formatVersion, colorSpace, maxColors, bytes }` with the bytes in base64, and the constructor takes it back (done in `../index.d.ts`).
- **D5 keep:** `transfer` stays per worker, documented with the reuse trap.
- **D6 keep:** narrow on `indexBits`.
- **D7 keep:** `getClusteringInfo`, matching `ClusteringInfo`; `k` and `colors` as now.

### D3: what slicing by default would cost on a browser main thread

Each call one-shot (as today) and sliced (an unaborted `signal`), alternating, kodim23 scaled, headless Chromium 158 through `dist/` (`bench/spikes/api-5/slicing-default.mjs`; three runs: `results-slicing-default.txt`, `-2.txt`, and `-noprobe.txt` without the blocking probe):

| Call | Sliced takes longer by | Longest block, one-shot | Longest block, sliced |
|---|---|---|---|
| `buildClustering`, 0.4 to 10.7 MP | 4% to 21% (about 10%) | 0.13 s to 3.6 s | 20 to 47 ms |
| `buildClustering`, `precision: 6` | 2% to 14% | 41 to 293 ms | 10 to 23 ms |
| `quantize(image, 16)` | 0% to 16% (about 11%) | 0.12 s to 3.7 s | 20 to 56 ms |
| `quantize(image, palette)`, dithered or not | 1% to 8% | 5 to 622 ms | 5 to 36 ms |

In Node, through `dist/`, the same clustering costs 2% to 5% more sliced (`results-slicing-node.txt`), as the earlier spikes found (`bench/spikes/slicing-build`, `slicing-mapping`). The browser's extra cost is the yield between slices: about 1 ms per 10 ms slice. A call that finishes in its first slice never yields.

## Requests, not for 5.0's shape

Additive later, or recipes: clustering several frames into one palette (pixel, science: the guides stack frames into one image); hex output (react); the merge tree and cut by distance (science); the error of any palette on an image, to compare with k-means (science); Lloyd refinement (science; ROADMAP); packed 4-bit indices (eink); assigning `chooseFrom`'s picks to slots (eink); greyscale formats and row stride (senior); `Palette.equals` or a hash (wrapper); `onProgress` on `chooseFrom` (senior); a size estimate for a clustering (node, senior).

### D3: bringing the cost down

Yielding was not the cost: alone, a yield takes 3 µs (`scheduler.yield()`) to 13 µs (a new `MessageChannel`), and a sliced call that never yields (a slice of 10⁹ ms) cost as much as one that does. Replacing the clock the WebAssembly reads with one that does nothing removed nearly all of it (`bench/spikes/api-5/yield-cost.mjs`, `results-yield-cost.txt`). The merge loop read `performance.now()` every 4 iterations, 51,489 times on kodim23 and 345,361 at 2.5 MP, at about 0.2 µs each in Chromium. Reading it every 0.125 to 0.5 ms instead, with an adaptive stride (`clock_expired` in `src/clustering.cpp`), cuts the reads about 50-fold, keeps the longest slice where it was (`results-yield-cost-before.txt`, `-after.txt`), and leaves output unchanged. Side by side in one page (`clock-stride.mjs`, `results-clock-stride.txt`):

| Call, kodim23 at 0.4 / 2.5 / 10.7 MP | Sliced, shipped | Sliced, adaptive |
|---|---|---|
| `buildClustering` | +13.6 / +9.5 / +9.6% | +2.7 / +4.7 / +6.2% |
| `buildClustering`, `precision: 6` | +12.8 / +7.9 / +10.1% | +4.4 / +1.4 / +3.9% |
| `quantize(image, 16)` | +12.1 / +13.6 / +6.5% | +4.1 / +2.7 / −0.6% |
| `quantize(image, palette)`, dithered | −2.3 / +2.8 / +3.1% | +1.9 / +2.2 / +5.9% (mapping already read the clock rarely) |

The change ships in 4.4.0 for every sliced call.

### D3: what slicing by default must also handle

Five questions the decision left open, judged on 2026-12-10 (the maintainer asked for judgement on these; an opt-out option was turned down at about 3%), then revised after `roadmap-steward` and `api-steward` read them:

1. **Two or more calls at once.** Every call copies its image into the WebAssembly heap before it returns. A call that runs in one go is finished before the next starts; sliced calls interleave, so `Promise.all` over many images puts all of them in the heap at once, under its 2 GB cap, and every result arrives at the end instead of one by one. Measured in Node with `signal` (`bench/spikes/api-5/concurrent.mjs`, `results-concurrent.txt`; its timings are noise, not a speed-up): 48 images of 10.7 MP (2.05 GB of pixels) all finish in one go; sliced, 2 fail with `out-of-memory`. **Decided:** in 5.0 every sliced call on a thread waits its turn, in call order, whatever made it slice (by default on a page, or `signal`/`onProgress` anywhere), as calls on a worker already do; a call that runs in one go (in a worker or Node, without either) runs at once, as in 4.x. What callers see, for the docs:
   - Nothing overtakes. A quick `quantize(image, palette)` waits behind a long clustering; cuts of a clustering (`getPalette` and the rest) are synchronous JavaScript in 5.0, so a slider's re-cuts never wait.
   - A waiting call keeps its own copy of its pixels in JavaScript (as calls made before the module has loaded do today), so the rule that a call takes its bytes before it returns stands. The heap then holds one image at a time, as in 4.x, but the copies are still memory: about 2 GB for those 48 images, outside the heap's cap. Measure with the queue once it exists; don't promise "no more memory than 4.x". For many large images the docs recommend `await` in a loop or a worker.
   - A signal counts the waiting time (`AbortSignal.timeout(2000)` on a call queued behind a 3 s one rejects), and an aborted waiting call leaves the queue at once with the signal's reason. `onProgress` first reports when the call starts.
   - The queue belongs to one copy of the library: two copies (ESM and CommonJS, two bundles) and separate workers still run in parallel.
2. **Hidden tabs.** Browsers throttle timers in background tabs (once a second, then once a minute after five minutes in Chrome) and may freeze a hidden page between tasks (Android after five minutes). The library hands control back through `MessageChannel`, which is not a timer, but no browser documents whether it is throttled, and headless and Xvfb Chromium keep every tab visible, so it was not measured here. First judged: stop handing control back while the page is hidden. Dropped on review: a call that doesn't hand control back can't see the page become visible again (the change arrives as a task), so a call started in a hidden tab would freeze the page for up to 3.6 s after the user came back. **Decided:** a sliced call always hands control back. Before 5.0, `bench/spikes/api-5/background-tab.html` (served by `npm run demo`) times both forms in a hidden tab in Chrome, Firefox and Safari. Only if sliced calls are much slower there: longer slices while hidden (about 100 ms), still handing control back.
3. **Where calls slice by default.** Where there is a page and no server runtime, checked on each call (tests can stub `document`): `typeof document === 'object'`, and not (`process.versions.node` present and `process.versions.electron` absent). So browser pages, iframes, extension pages and content scripts, and Electron renderers slice (a context-isolated renderer has no `process` and counts as a browser); workers, service workers, Node, Deno and Bun (both report `process.versions.node`) and Electron's main process don't. Node with jsdom or happy-dom (component tests) doesn't: no one is looking at that page, and its yields would go through `setImmediate`, which test runners' fake timers replace, so a call would never finish. To test in 5.0: each of these that CI can run. The docs give the rule in one sentence, and say that `signal` or `onProgress` makes any call slice, so the page's behaviour can be reproduced in Node tests.
4. **Smoothness.** Slices are about 10 ms, the longest 21 ms on 10.7 MP: clicks, typing and scrolling stay responsive, but an animation at 60 frames a second can still drop a frame. The docs keep recommending a worker for large images and pages that animate, and present default slicing as the safety net, not the answer.
5. **Docs.** docs/performance.md and the API reference say all of the above plainly; docs/stability.md and the 5.0 migration guide list the change in behaviour (calls on a page don't block it, sliced calls run one at a time in call order).
