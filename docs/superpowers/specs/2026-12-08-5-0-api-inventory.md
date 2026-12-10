# 4.x API inventory, for a 5.0 redesign

**Status:** groundwork, not a spec. Nothing here is decided. The maintainer is considering a 5.0 API built around objects and well-defined types, because 4.x mixes free functions, methods on tagged bytes and worker handles, and the same operation looks different in each. This document lists what 4.x offers, every route to each operation, and where the routes disagree. It also records which settled decisions explain each disagreement, so that a 5.0 design knows what it would reopen.

Sources: `src/index.d.ts`, `src/worker.d.ts`, `docs/api.md` and `docs/PRINCIPLES.md` as of 4.x on 2026-12-08.

## 1. The nouns

| Noun | What it is in 4.x | Has methods? | Survives clone and storage? |
|---|---|---|---|
| Image (`ImageLike`) | A union: a bare `Uint8Array` (RGBA), `ImageData`, or a `RawImage` `{ data, format, width?, height?, premultiplied? }` | no | yes (plain data) |
| `Palette` | A tagged `Uint8Array` of flat RGB with a hidden `colorSpace`. Functions also take a plain `PaletteLike` | **no** (settled: "Palette keeps no methods") | bytes yes, tag no |
| `Clustering` | A tagged `Uint8Array` in the stored format, with non-enumerable methods | **yes, 6** | bytes yes, tag and methods no |
| `Swatches` | `{ palette, weights, shares }` | no | yes |
| `ClusteringInfo` | `{ formatVersion, colorSpace, precision, transparent, maxColors, totalWeight, mse, explained }` | no | yes |
| `IndexedImage` | `{ palette, colors, transparentIndex, indexBits, indices, width?, height? }` | no | yes |
| `PaletteChoice` | `{ indices, palette }` | no | yes |
| `AgglomerativeWorker` | A live worker: the 8 functions as methods, plus `cluster`, `load` and `terminate` | yes | no (live) |
| `ClusteringHandle` | A live handle to an image **and** its clustering, kept in a worker | yes, 9 + `release` | no (live) |
| `LoadedClusteringHandle` | A live handle to a clustering **only**, kept in a worker | yes, 6 + `release` | no (live) |

The library has no image type of its own. An image is validated again on every call, and the only place one is "kept" is inside a `ClusteringHandle`.

## 2. Every route to every operation

The routes are:
- **fn**: a main-entry function;
- **sw**: a worker-entry function, run in the shared worker;
- **w.**: a method on a `createWorker()` worker;
- **c.**: a method on a `Clustering`;
- **h.**: a method on a `ClusteringHandle` from `worker.cluster(image)`;
- **l.**: a method on a `LoadedClusteringHandle` from `worker.load(clustering)`.

| Operation | fn | sw | w. | c. | h. | l. | Routes |
|---|---|---|---|---|---|---|---|
| Cluster an image | `buildClustering(image, o)` | same | same | — | `w.cluster(image, o)`, then `h.getClustering()` | — | 4 |
| Palette at k | `buildPalette(image, k, o)` | same | same | `getPalette(k)` | `getPalette(k)` | `getPalette(k)` | 6 |
| Swatches at k | `buildSwatches(image, k, o)` | same | same | `getSwatches(k)` | `getSwatches(k)` | `getSwatches(k)` | 6 |
| Error curve and totals | — | — | — | `getClusteringInfo()` | `getClusteringInfo()` | `getClusteringInfo()` | 3 |
| Choose k entries of a fixed palette | — | — | — | `chooseFrom(p, k, o)` | `chooseFrom(p, k, o)` | `chooseFrom(p, k, o)` | 3 |
| Map at k (image out) | `quantize(image, k, o)` | same | same | `quantize(image, k, o)` | **`quantize(k, o)`** | `quantize(image, k, o)` | 6 |
| Map at k (indices out) | `quantizeToIndices(image, k, o)` | same | same | `quantizeToIndices(image, k, o)` | **`quantizeToIndices(k, o)`** | `quantizeToIndices(image, k, o)` | 6 |
| Map with a palette (image out) | `quantizeWithPalette(image, p, o)` | same | same | — | **`quantizeWithPalette(p, o)`** | — | 4 |
| Map with a palette (indices out) | `quantizeToIndicesWithPalette(image, p, o)` | same | same | — | **`quantizeToIndicesWithPalette(p, o)`** | — | 4 |
| Restore a type to bytes | `new Palette(bytes, cs)`, `new Clustering(bytes)` | (re-exported) | `w.load(bytes)` gives a handle | — | — | — | 3 |
| Load the module | `init({ wasm })`: loads and awaits | `init({ wasm, script })`: records and resolves | `w.init({ wasm })`: records and resolves; or `createWorker({ wasm })` | — | — | — | 4 |
| Stop or free | — | `terminate()` | `w.terminate()`, `await using` | — | `h.release()`, `await using` | `l.release()`, `await using` | 5 |
| Constants | `version`, `formatVersion`, `errorCodes`, `isCodedError`, `colorSpaces`, `imageFormats`, `alphaModes`, `ditherMethods`, `ditherSteps` | same | — | — | — | — | |

**Counts.** There are about 12 operations, reached through these call sites:
- 8 main-entry functions and 6 `Clustering` methods;
- 8 shared-worker functions, plus `terminate` and `createWorker`;
- 11 worker methods;
- 10 `ClusteringHandle` methods and 7 `LoadedClusteringHandle` methods.

That's 52 call sites in all. Every one has to agree with the others in docs, types and tests (`test/api.test.js` checks most of this).

There are also 9 option types: `ClusteringOptions`, `MappingOptions`, `QuantizeOptions`, `IndexOptions`, `QuantizeIndexOptions`, `MappingIndexOptions`, `ChooseOptions`, `ProgressOptions` and `CancelOptions`.

## 3. Where the routes disagree

Each finding gives the evidence, then the decision that explains it, where one exists.

1. **One name, three argument lists.** `quantize` is `(image, k, o)` as a function, a clustering method and a loaded-handle method, but `(k, o)` on a cluster handle, which keeps its image. The same holds for `quantizeToIndices`. `quantizeWithPalette` is `(image, p, o)` as a function but `(p, o)` on a cluster handle, so the palette moves from second argument to first. api.md needs a table to explain the two handles (`| Handle from | Keeps | Maps with |`), which is the symptom.
   *Why:* the cluster handle keeps the image so that re-mapping copies nothing across the thread boundary (3.0).

2. **One name, two meanings.** `quantize(image, k, o)` as a function clusters and then maps, and takes `QuantizeOptions` (clustering plus mapping options). `clustering.quantize(image, k, o)` only maps, and takes `MappingOptions`. So `{ precision: 6 }` is accepted by one and throws on the other, under the same name with the same arguments.
   *Why:* methods take their function form's name without the receiver suffix (PRINCIPLES "Names follow their family"). That rule was written for `…FromClustering`, whose removal in 4.0 left the method sharing a name with a different function.

3. **Gaps in the matrix.**
   - Mapping with a palette is on the cluster handle but not on `Clustering` or the loaded handle (api.md: "use `worker.quantizeWithPalette`").
   - The cluster handle has `getClustering()` and the loaded handle doesn't.
   - `getClusteringInfo` and `chooseFrom` have no one-shot or function form.

   Each gap is reasoned locally, for example "you passed the clustering in and still have it", but a user has to learn every one of them.
   *Why:* "Palette keeps no methods"; "Off the calling thread, the handle is the answer"; new cut-or-search functions are methods only (settled, 3.8 and 4.0).

4. **`Palette` and `Clustering` are treated asymmetrically.** Both are tagged bytes made by a constructor. A clustering has methods; a palette has none, so the most common two-step flow (cut, then map) switches style halfway: `clustering.getPalette(k)` then `quantizeWithPalette(image, palette)`.
   *Why:* methods go only where every caller holds the tagged form. Palettes usually arrive as plain bytes (`PaletteLike`), so a method on `Palette` would be missing for most callers.

5. **The same value behaves differently depending on what was imported.** A `Clustering` returned by a worker (`h.getClustering()`, `w.buildClustering`) has methods that run on the calling thread and reject with `wasm-load-failed` unless the main entry is imported there. A value from a worker entry can't be used with that entry's own methods.
   *Why:* settled in 3.3. Routing a clustering's methods to the worker that made it was rejected, because workers can be terminated and stored bytes have no worker.

6. **`init` has three behaviours.** The main entry's `init` loads the module and settles when it's loaded or has failed. The worker entry's `init` and `w.init` record options and resolve at once, so failures surface on the next call. The shared worker's version also takes `script`.
   *Why:* a worker's start is asynchronous and its failures are reported per call (3.x).

7. **A 2×2 product encoded in names.** Image or indices out, times k or palette in, gives four mapping functions: `quantize`, `quantizeToIndices`, `quantizeWithPalette` and `quantizeToIndicesWithPalette`. Each is then repeated on every receiver, so most of the 52 call sites come from this product.
   *Why:* "…WithPalette" is a name family kept since 3.0, and indexed output was added as its own function (3.0) because its result type differs.

8. **One option, two roles.** `transparent` is a `ClusteringOptions` key (the alpha cutoff, recorded in the clustering) and an `IndexOptions` key (whether there's a transparent entry, and its cutoff). `quantizeToIndices` takes both under one key. In indexed output, `k` counts the transparent entry, so the palette is `buildPalette(image, k - 1, { transparent })`.
   *Why:* settled ("Indexed output: `transparent` is `boolean | cutoff`, and `k` counts the transparent entry"), so that one setting gives the same palette everywhere.

9. **Two palettes in one result.** `IndexedImage` has `palette` (with the transparent entry, for encoders) and `colors` (without it, for mapping again). Passing `palette` back to a mapping function is the trap that `colors` exists to avoid.

10. **Result types follow the input.** `quantize` returns the type of image it was given (`ImageResult<I>`). The cluster handle returns the type of the image given to `cluster`. `quantizeToIndices` always returns an `IndexedImage`. This is consistent, but it isn't visible in any name.

## 4. What a redesign would reopen

| A 5.0 object model would likely… | Which reopens |
|---|---|
| give `Palette` methods (`palette.map(image)`) | "Palette keeps no methods" and "Methods go where losing them costs nothing" |
| make `Palette` and `Clustering` real classes rather than tagged bytes | "tagged plain `Uint8Array`s, made by plain functions" (the `toEqual` and clone reasons) |
| give one operation one name and one argument list on every receiver | the handle that keeps its image (finding 1), or the cost of re-sending pixels to a worker |
| separate "cluster then map" from "map" by name (finding 2) | `quantize` as the one-shot name, settled with the verb names in 3.4 |
| route a clustering's methods to the worker that made it | the 3.3 rejection (finding 5) |
| make an image an object (`Image.from(...)`), validated once | "no state kept across calls" (charter test 4), only if it caches anything |
| express image or indices and k or palette as arguments, not names (finding 7) | the `…WithPalette` family and the separate `IndexedImage` function |

What should probably **stay**, whatever the model:
- results as plain data that survive `structuredClone` and storage;
- the same arguments, results and errors from both entries;
- errors with `code` and `argument`;
- byte-identical output (the golden hashes);
- the clustering format, whose versioning rules already allow new header fields.

## 5. Notes from the brainstorm (2026-12-08)

- **Other algorithms.** The API's distinctive parts (nested palettes, any-k cuts, split order, swatch weights, the error curve) all come from Ward's tree. k-means refinement measured as "a palette beside the cut", not a new tree (ROADMAP "Considered", "A better tree"). So in an object model it fits as an option on a cut that returns a non-nested `Palette`, not as a second engine behind a shared interface.
- **Beyond images.** Below its image layer, the engine is "weighted 3D points to Ward tree to cut". A layered 5.0 could keep that layer internal and later expose, without breaking anything:
  - weighted colour lists, such as a palette across many images (the same engine);
  - other low-dimensional points (the grid works; the SIMD layout assumes three coordinates).

  High-dimensional data needs a different engine and isn't in scope. Nothing concrete has been asked for, so this is a constraint on the 5.0 shape ("don't make these impossible"), not a feature.
- **Process.** A 5.0 design written from this inventory is a spec. It gets the three stewards and `user-advocate`, plus a cold-read user on the proposed docs (CLAUDE.md "Design review").
