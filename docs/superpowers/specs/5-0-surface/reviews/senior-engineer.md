# 5.0 surface: independent design review (senior engineer)

Files reviewed: `index.d.ts`, `worker.d.ts` and `examples.ts` in `docs/superpowers/specs/5-0-surface/`. I read nothing else.

## Verdict

The surface is coherent and well above average. It has one engine with the same calls on the main thread and on a worker. Results are values that cut synchronously in JavaScript. Images say their own layout. Errors carry a code and an argument. The option vocabulary is small and regular. The weaknesses are in the details.

1. Colour-space semantics now come from three sources: the palette's tag, the clustering's space and the `chooseFrom` option. The tag is lost silently by the most natural storage path, `.bytes`.
2. Several types look stricter than they are. Excess-property checks only cover object literals, and `premultiplied` is not checked through `ImageLike`.
3. `Clustering.toJSON(): never` and the per-worker `transfer` flag are runtime traps.
4. The main-thread calls are async but block the thread unless `onProgress` or `signal` is given.
5. The examples contain a real bug (`await using` combined with a long-lived handler).

None of these is a blocker for the overall shape. Two of them (the colour-space rule and the blocking async calls) are major enough to settle before 5.0 ships. After that the shape can be frozen.

## Strengths (ranked)

1. **One engine with identical signatures (`Engine`, `typeof main.quantize`).** Code can switch between the main thread and a worker without changes. Overloads survive because of `typeof`.
2. **Cuts are synchronous and in JavaScript (`getPalette`, `getSwatches`, `getClusteringInfo`).** This removes the handle and round-trip machinery that worker APIs usually grow. Example 16, a slider over a clustering made in a worker, is the right showcase.
3. **Images state their layout (`RawImage` with a required `format`, `width` and `height`; no `width` option).** This removes a whole class of silent mis-reads. A bare `Uint8Array` is rejected at both compile time and run time.
4. **Stored data has a clear story.** `Clustering.bytes` comes with a checksum and versioning. `unsupported-version` is distinct from `invalid-clustering`. The constructor validates.
5. **The error model:** `code`, plus `argument` with an `options.${string}` path, a type guard, and a frozen `errorCodes` list. Aborts reject with `signal.reason`, as `fetch` does.
6. **The option-shape rule** (a plain value, or an object form once there are several settings). `DitherOptions` is a proper discriminated union (`steps?: undefined` on the non-ordered branch).
7. **`IndexedImage` serves encoders directly.** It has `entries` (with the transparent slot), `palette` (without it) and `transparentIndex`. Examples 10 and 11 show why both arrays exist.
8. `ImageResult<I>` preserves the input kind, and `Symbol.asyncDispose` is a modern touch.

## Weaknesses (ranked)

### Major

**M1. The palette's colour-space tag is lost silently by `.bytes`, and colour-space sources are inconsistent.**
- Where: `Palette.colorSpace` ("where the colours were made and are matched"); `MappingOptions` ("no colorSpace"); `ChooseOptions.colorSpace` ("default 'rgb'"); `PaletteLike` includes `Uint8Array`.
- Why it matters:
  - Users are told to store `clustering.bytes`, so they will store `palette.bytes` too. Reloading those bytes as a plain `PaletteLike` silently switches OKLab matching to RGB, with different output and no error.
  - "Where it was made" is conflated with "where to match". Extracting in RGB and dithering in OKLab requires re-wrapping the palette (`new Palette(p.bytes, 'oklab')`).
  - `chooseFrom` breaks the rule the rest of the API follows: it takes a `colorSpace` option even though it receives both a `Clustering` (which has a space) and possibly a tagged `Palette`. Which one wins?
- Fix:
  - Restore `colorSpace?: ColorSpace` in `MappingOptions` as an override that defaults to the palette's tag (`'rgb'` for plain arrays).
  - In `chooseFrom`, default to `palette.colorSpace ?? clustering.colorSpace` and document the precedence in one sentence that applies everywhere.
  - Alternatively, make the tag survive `.bytes`, for example with a `Palette.toBytes()` that appends a space byte. I would not do this, because it is less obvious.

**M2. The main-thread calls are `async` but block the thread.**
- Where: `ProgressOptions.onProgress` ("runs the call in slices"). By implication, without `signal` or `onProgress` the WebAssembly runs in one go.
- Why it matters:
  - A browser user calling `await quantize(img, 64)` expects it not to freeze the UI. It freezes until the call ends.
  - Passing a logging callback changes the execution strategy and the speed, which is a surprising side effect for an observer callback.
  - `signal` cannot cancel a non-sliced call anyway, so `signal` alone must already force slicing. That coupling is invisible in the types.
- Fix: add an explicit, documented control (`slice?: boolean | { budgetMs }`). Alternatively, slice by default on the browser main thread and keep the one-shot path for Node and workers. Either way, state the rule in the declaration comment of every engine function.

**M3. `Clustering.toJSON(): never` throws.**
- Where: `toJSON(): never; // JSON.stringify(clustering) throws`.
- Why it matters: a clustering inside any state object breaks code you don't own. Loggers (pino, winston), Redux and Zustand devtools, Next.js props serialisation, `console` in some runtimes and test snapshot serialisers all fail with an exception, far from the cause. It is also asymmetric with `Palette.toJSON()`.
- Fix:
  - Make `toJSON()` return a lossless, documented form, for example `{ format: 'agglomerative-clustering', version: 3, base64: string }`, and accept that form in the constructor.
  - At minimum, return a harmless summary (`{ colorSpace, maxColors, bytes: '<n bytes>' }`) rather than throwing.
  - A typed `never` return also misleads anyone who calls it directly.

**M4. `transfer` is a per-worker flag, but its effect is per call and destructive.**
- Where: `WorkerOptions.transfer?: boolean`.
- Why it matters: with `transfer: true`, example 16's pattern (reusing `imageData` in a slider handler) detaches the buffer on the first call, and every later call fails. Whether to give up a buffer is a decision about one call site, not about the whole worker.
- Fix: make it a per-call option (`{ transfer: true }` on engine calls, ignored on the main thread), or keep the worker default and allow a per-call override.

**M5. The types are weaker than `mistakes()` suggests.**
- Where:
  - `quantize(image, palette, options?: MappingOptions)`. `{precision: 6}` and `{colorSpace: 'oklab'}` are rejected only by excess-property checks on fresh literals. `const o = { precision: 6, dither: true }; quantize(img, pal, o)` compiles.
  - `RawImage.premultiplied?: F extends 'rgba'|'bgra' ? boolean : false`. With the default `F = ImageFormat`, this distributes to `boolean`, and `ImageLike` uses the default. So `buildPalette({ format: 'rgb', premultiplied: true, ... }, 8)` compiles. It is caught only if the user writes `RawImage<'rgb'>`.
- Why it matters: the tests give false confidence, and a run-time `invalid-argument` follows code that type-checked.
- Fix:
  - Make `RawImage` a discriminated union over `format`, for example `{ format: 'rgba'|'bgra'; premultiplied?: boolean } | { format: 'rgb'|'rgbx'|'bgrx'; premultiplied?: false }`, keeping a generic alias if needed.
  - Give `MappingOptions` (palette overloads) `precision?: never; alpha?: never; colorSpace?: never`, and split the `transparent` meanings (see m2) so the intersections still work.

**M6. The example code has a lifetime bug.**
- Where: example 16: `await using worker = createWorker(); ... slider.oninput = async () => show(await worker.quantize(...))`.
- Why it matters: the worker is disposed when `useCases()` returns, so every later slider event rejects with `worker-terminated`. Examples get copied.
- Fix: use `const worker = createWorker()` with an explicit `terminate()` when the UI is torn down. Keep `await using` for one-shot scripts.

### Minor

**m1. `k` means different things in sibling functions.** In `quantize(image, k)`, k counts colours. In `quantizeToIndices(image, k)`, k counts the transparent entry. Example 12 shows the cost: with a stored clustering the user must call `getPalette(255)` and pass `transparent` back by hand. If they forget, the GIF silently has one wasted entry or none for transparency.
- Fix: name the parameter `entries` in `quantizeToIndices` (both in the types and in the `argument` code), or add a `Clustering`-taking overload `quantizeToIndices(image, clustering, entries)` that applies the stored cutoff itself.

**m2. `transparent` has two meanings in one intersected key.**
- Where: `ClusteringOptions.transparent` (exclude pixels from clustering) and `IndexOptions.transparent` (add an index entry).
- Problem: in `quantize(image, k, { transparent })`, it is unstated what happens to below-cutoff pixels in the output. In `quantize(image, palette, ...)` the option is an error, but in `quantizeToIndices(image, palette, ...)` it is allowed.
- Fix: document the output behaviour for `quantize`, or split the key (`exclude` for clustering, `transparentEntry` for indexing).

**m3. `Clustering` accepts v2 bytes, but `getSwatches` and `getClusteringInfo` then throw.** The type gives no hint.
- Fix: expose `readonly formatVersion` (and/or `hasWeights`) on `Clustering`, and say which error code these methods throw.

**m4. `readonly bytes: Uint8Array` is mutable.** This applies to both `Palette.bytes` and `Clustering.bytes`.
- Why it matters: reads are synchronous JavaScript that trusts the constructor's validation. Mutating `clustering.bytes` afterwards yields garbage, or reads past the end of the data.
- Fix: say whether the constructor copies (stated for `Palette`, not for `Clustering`). Either copy and re-validate lazily, or document "do not mutate".

**m5. Off-by-one indexing in `mse[k - 1]` and `explained[k - 1]`.** Example 5 needs `findIndex(...) + 1`.
- Fix: add `colorsFor(explained: number): number` (or `kForError`), or pad index 0 (NaN) so that `mse[k]` works. Rename `explained` to `explainedVariance`. Say that the `mse` units depend on `colorSpace` and are not comparable across spaces.

**m6. `IndexedImage.entries` and `palette` are near-synonyms.** Users will pass `palette.bytes` to an encoder and lose the transparent slot. It is also unstated whether `indices` index `entries`, and whether the transparent entry is always last.
- Fix: rename to `colorTable` (encoder) and `palette` (reuse), and state "indices index `colorTable`; the transparent entry is last".

**m7. `indexBits` narrowing is unavoidable even for `k ≤ 256`.** Examples 9 and 10 need an `if` that silently does nothing otherwise.
- Fix: guarantee 8-bit indices when the entry count is ≤ 256 and say so. Optionally add a helper type, or a `forceIndexBits` option.

**m8. Dual-package hazard for the classes.** `instanceof Palette` fails across an ESM copy and a CommonJS copy, or across two installed versions. `PaletteLike` does not accept a foreign `Palette` (it is not a `Uint8Array`).
- Fix: brand with `Symbol.for` plus `Symbol.hasInstance`, or accept `{ bytes, colorSpace }` structurally in `PaletteLike`. The latter would also let a structured-cloned palette be passed without re-wrapping.

**m9. `chooseFrom` breaks local patterns.**
- `ChooseOptions` has `signal` but not `onProgress`: extend `ProgressOptions`.
- It returns `indices: number[]`, while everything else uses typed arrays.
- The name reads poorly without a receiver. `choosePaletteEntries` or `selectFromPalette` say what is chosen.

**m10. Redundant ways to load the WebAssembly in a worker.** Both `createWorker({ wasm })` and `worker.init({ wasm })` exist; the precedence and the effect of repeating them are unstated. Pick one, or document "`init` after `createWorker({ wasm })` is a no-op or an error". Separately, it is unstated whether the shared worker restarts on next use after `terminate()`.

**m11. Storage size has no cap.** A clustering stores every merge: 21 B per distinct colour, so a 1M-colour photo is about 21 MB. Users who store one per image in IndexedDB will want `buildClustering(img, { maxColors: 4096 })` to truncate the hierarchy. It is additive, but decide it before the format is frozen in user databases.

**m12. Missing pieces users will expect** (each is additive):
- hex/CSS output and iteration on `Palette` (`toHex()`, `[Symbol.iterator]` over `[r,g,b]`). color-thief and node-vibrant users expect these.
- `RawImage.stride` (rowBytes) for WebGPU readbacks and padded buffers.
- Greyscale formats, or at least a documented recipe.
- A downsampling/sampling option for very large photos.
- Clustering several frames together; at least document the recipe of stacking equal-width frames into one `RawImage`.
- Exporting `Engine` from the main entry too, so that `const e: Engine = useWorker ? createWorker() : main` reads naturally.

### Nits

- The "seven engine calls" comments in both files list six (`init` plus five).
- `getClusteringInfo()` on a `Clustering` is redundant: use `getInfo()` or an `info` getter. `ClusteringInfo` also repeats `colorSpace` and `maxColors` from the instance.
- The parameter is named `colors` in the union overload and `k` elsewhere, and the error `argument` is `'k'`. Pick one.
- `ErrorArgument` has both `'colorSpace'` and `'options.colorSpace'`. Say which argument the bare `'colorSpace'` refers to (the `Palette` constructor's second argument).
- `precision` (1–8) is really bits per channel; `bits` or the doc comment should say so.
- `transparent: true` means 128, which is a magic number. Export the constant.
- `ImageResult` turns a `Uint8ClampedArray` `RawImage` input into a `Uint8Array` output. This is defensible but a surprise; state it.
- There is no way to choose an output format different from the input (for example `rgba` in, `rgb` out).
- The `Clustering` constructor rejects an `ArrayBuffer`, the result of `fetch().arrayBuffer()`; consider accepting one.

### Extensibility

The shape takes other algorithms reasonably well:
- `buildPalette(img, k, { method: 'median-cut' })` and a new engine call such as `refinePalette(image, palette)` (k-means) are additive.
- `Palette` is algorithm-neutral, and so are `quantize` and `quantizeToIndices` given a palette.

The constraints are these:
- `Clustering` is specifically a Ward hierarchy, and its cuts are promised to be synchronous JavaScript. Any cut-time improvement that needs WebAssembly (a refined cut, or a cut constrained by a fixed palette) cannot be a method and must be an engine function. Accept that explicitly now.
- `ErrorCode` and the name lists will grow, which breaks exhaustive `switch` statements in users' TypeScript. Say in the stability policy that adding union members is not a breaking change.

### Over-engineering

- The generic `RawImage<F>` with a conditional `premultiplied` adds complexity and does not deliver the check (M5).
- `toJSON(): never` is clever but harmful (M3).
- Eight exported name lists are acceptable, but one `names` object would do.

## Questions for the authors

1. Why remove `colorSpace` from mapping rather than keep it as an override that defaults to the palette's tag? What is the intended path for someone who stored `palette.bytes` from an OKLab extraction?
2. Is main-thread blocking without `onProgress` or `signal` intended for browsers? What do the docs tell a React user who calls `quantize` in an effect?
3. Does `new Clustering(bytes)` copy the bytes? What happens if the caller mutates `bytes` after construction?
4. In `quantize(image, k, { transparent })`, what colour do below-cutoff pixels get in the output?
5. Is the transparent entry always the last element of `entries`, and do `indices` index `entries` in every case?
6. Are 8-bit indices guaranteed when the entry count is ≤ 256?
7. Is `instanceof Palette` / `Clustering` branded across package copies, and why doesn't `PaletteLike` accept `{ bytes, colorSpace }`?
8. What is the expected size of a clustering for a typical 12 MP photo, and was a `maxColors` cap considered before freezing storage habits?
9. How should code choose between `createWorker({ wasm })` and `worker.init({ wasm })`? Is the shared worker restartable after `terminate()`?
10. Will future cut features be engine functions, given that methods are promised to be synchronous and WebAssembly-free?
