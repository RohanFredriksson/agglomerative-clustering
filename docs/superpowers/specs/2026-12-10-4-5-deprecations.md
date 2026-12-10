# 4.5: deprecate what 5.0 removes

Date: 2026-12-10. Status: approved by the maintainer on 2026-12-10, with the recommended answers (yes to `entries`; deprecated overloads for every call shape in table A; no warnings). Revised after review by the three stewards and `user-advocate` (findings at the end).

## Why

The maintainer decided on 2026-12-10 that what 5.0 removes is deprecated in 4.x first (ROADMAP "5.0", PRINCIPLES "Decided for 5.0"). docs/stability.md promises the same: "Anything slated for removal is first marked `@deprecated` in the types and keeps working for the rest of that major version." 4.4.0 did the `…WithPalette` functions. 4.5 does the rest, so a 4.x user can see, in their editor, every call that will stop working in 5.0, and move the ones that have a 4.x replacement now.

Rules this spec keeps:

- **No new API in 4.x**, except what the maintainer allows (4.4.0's palette form of `quantize` was the one exception so far). Question 1 asks for a second.
- **Nothing changes behaviour.** Every deprecated call keeps working, with the same results and errors, through 4.x. There are no run-time warnings (question 3).
- **A tag points to something that works when it can.** Where the replacement exists only in 5.0, the tag says so (the API review's table "What 4.x can deprecate").

## What gets marked

### A. Replaced by something that works in 4.x

| 5.0 removes | 4.x replacement | Checked |
|---|---|---|
| `buildSwatches(image, k, options)` (main entry) | `(await buildClustering(image, options)).getSwatches(k)` | Same swatches: `getSwatches` cuts the same clustering. (On the worker entry, see table B.) |
| `clustering.quantize(image, k, options)` | `quantize(image, await clustering.getPalette(k), options)` | The palette carries the clustering's space, so it maps the same. |
| `clustering.quantizeToIndices(image, k, options)` | A ready function in docs/migrating.md (about 12 lines): `quantizeToIndices(image, await clustering.getPalette(n), options)`, adding `transparent: cutoff` (the clustering's, `getClusteringInfo().transparent`, unless options name one) only when the image's format has alpha, and with `n` = `max(1, k - 1)` when the image has a pixel below the cutoff (a scan of the alpha bytes), else `k`. The tag itself points at the 5.0 form ("cut `k - 1`, the transparent entry is added"); the docs also give that simple form, which differs only on opaque images, by one colour. The function is a test (`test/recipes.test.js`) checked against the method, so the docs can't drift. | Identical indices, palette and `transparentIndex` on opaque, binary-alpha and soft-alpha images at k = 2, 16, 255 and 256, dithered (a scratch check through `dist/`; becomes the test). Two cases the first form missed, found in review and confirmed: an `rgb` image (the method maps it; passing the clustering's cutoff throws `invalid-argument`, so the function leaves `transparent` out for formats without alpha) and `k = 1` with transparent pixels (the method gives 2 entries; `getPalette(0)` throws, so `max(1, k - 1)`). The test covers both. Always cutting `k - 1`, the 5.0 rule, differs only on opaque images, by one colour. |
| The `width` option | `{ data, format, width, height }` | Works since 3.0. |
| `colorSpace` on mapping: `quantize(image, palette)`, `quantizeToIndices(image, palette)`, the `…WithPalette` functions, `clustering.quantize*`, the handles' mapping methods | `new Palette(bytes, space)`: a palette says where it matches | Works since 3.0. `colorSpace` stays on `quantize(image, k)` and `quantizeToIndices(image, k)` (it clusters) and on `chooseFrom` (its scoring space). |
| Bare `Uint8Array` images | `{ data, format: 'rgba', width, height }` | Works since 3.0. |
| `RawImage` without `width` and `height` | the same object with both | 5.0 requires both. |

### B. Replaced only in 5.0

| 5.0 removes | The tag says |
|---|---|
| `worker.cluster`, `worker.load`, `ClusteringHandle`, `LoadedClusteringHandle` (and their methods, `release` included) | Removed in 5.0, where every worker call takes the image and a palette or clustering, with no handles. In 4.x the nearest is `worker.buildClustering(image)`, a cut on the calling thread (main entry), and `worker.quantize(image, palette)`, which sends the image again each time (ROADMAP "5.0": handles are deprecated once a 4.x release has a replacement, "or else noted as removed in 5.0 in the 4.x docs"; this does both, pointing at the nearest 4.x calls). |
| `buildSwatches` on the worker entry (`worker.buildSwatches`, the shared worker's `buildSwatches`) | Removed in 5.0, where `worker.buildClustering(image)` and then `clustering.getSwatches(k)` runs anywhere. In 4.x that cut needs the main entry loaded on the calling thread (`Clustering` methods reject with `wasm-load-failed` without it): a second module on the thread the worker was meant to spare, so the tag doesn't send worker users there; it says the 4.x form needs the main entry. |
| `clustering.chooseFrom(palette, k)`, `handle.chooseFrom`, `loaded.chooseFrom` | Becomes `chooseFrom(clustering, palette, k)` in 5.0, on both entries. |
| `IndexedImage.palette` | Renamed `entries` in 5.0, where `palette` means the colours without the transparent entry. Unless question 1 adds `entries` now, it can only point to 5.0. |
| `IndexedImage.colors` | Renamed `palette` in 5.0. Order matters: move `palette` to `entries` first, then `colors` to `palette` (the tags and the migration notes say so). |
| `new Palette(length)`, `new Clustering(buffer, byteOffset, length)`, `new Clustering(number[])` | 5.0's constructors take bytes (`Palette`: `ArrayLike<number>`; `Clustering`: a `Uint8Array`, `{ bytes }` or its saved form). Deprecated constructor overloads. |
| The exported option types `MappingIndexOptions` and `CancelOptions` | Gone in 5.0 (`PaletteIndexOptions`, `ProgressOptions`): tagged, pointing at the 5.0 names where 4.x has them, else at the shape. |

### C. Not expressible in the types: docs only

These change in 5.0 without a name to tag. They go in a new "Preparing for 5.0" section of docs/migrating.md, each with what to do now, and in the CHANGELOG:

- `Clustering` and `Palette` become classes with `.bytes`, not `Uint8Array`s: code that writes one to a file or indexes it reads `.bytes` in 5.0.
- The cuts (`getPalette`, `getSwatches`, `getClusteringInfo`) become synchronous: `await` on them keeps working; `.then` doesn't.
- Every `init` settles when the module is ready.
- On a page's main thread every call slices by default, and sliced calls run one at a time in call order.
- The error code `'invalid-handle'` goes with the handles: a `switch` over codes drops that branch (a member of a union can't carry a tag).
- `IndexedImage.width` and `height` are always present (images always carry their size).

A hurried user won't open the migration guide, so the CHANGELOG and the README carry one line pointing to "Preparing for 5.0".

## How the types mark them

Tags on names (functions, methods, interfaces, fields) work as usual: editors strike through every use.

Tags on options don't reach users. Measured with TypeScript 5.9.3's language service (a scratch check): `@deprecated` on an option is reported where code reads the property, but not where a call writes it in an object literal, which is how options are given (`quantize(image, palette, { colorSpace: 'oklab' })` is not flagged). So the call shapes in table A that are about arguments (mapping `colorSpace`, `width`, bare `Uint8Array`, `RawImage` without its size) are marked with **a deprecated overload**: each image function gets overloads that take only what 5.0 takes (an `ImageData`, or a `RawImage` with `width` and `height`; options without `width` or, when mapping, `colorSpace`), and a last, `@deprecated` overload that takes everything 4.x does. For `quantize` and `quantizeToIndices` that is four: clean with a count (clustering options, `colorSpace` included), clean with a palette, clean with `number | PaletteLike` (a variable of that type is legal in 5.0), then the deprecated catch-all (implemented as two deprecated overloads, one with a count and one with a palette or a union, so each gets its own deprecation text; the last is today's signature). Each `Clustering` method overload carries its own `this:`; the worker's plain method signatures become overload lists, and the handle methods (no image argument) get options-only overloads. In the same check, a call with `{ colorSpace }` on a palette and a call with a bare `Uint8Array` resolved to the deprecated overload and were reported (diagnostic 6387); clean calls, and an options object held in a variable, were not. No call that compiles today stops compiling: the second overload is today's signature. The permissive deprecated overload goes last, so `Parameters<typeof quantize>`, `ReturnType` and assignments of `typeof quantize`, which read the last signature, see today's types. What the overloads flag beyond call shapes, all accurately for 5.0, and what the docs say about each: an image typed `ImageLike`, a generic wrapper `<J extends ImageLike>(img: J) => quantize(img, 4)`, and a user's own variable typed `RawImage` (its `width` is optional) all resolve to the deprecated overload; the fix is to type the image with its size. Missed: an options object held in a variable typed `MappingOptions`, even holding `colorSpace` (no excess-property check). Worse: a real type error now reports "No overload matches this call" across four signatures. A hand-written mock of `AgglomerativeWorker` must satisfy every overload (allowed: stability.md says implemented interfaces gain members; the CHANGELOG says so).

Cost: one more overload per image function and method in both `.d.ts` files, about 20 declarations, and the API snapshots change. Option types gain 5.0-shaped variants (`MappingOptions` without `colorSpace` and `width`); the existing names keep their current shape.

## Questions for the maintainer

1. **Add `IndexedImage.entries` in 4.5?** If yes: ROADMAP "5.0" and PRINCIPLES "Decided for 5.0" both say "except one" today and are amended in the same change to name two exceptions, and this as the last for 4.x; `entries` crosses the worker boundary like `palette`; `toEqual` tests on whole results gain a key (allowed in a minor release); a CHANGELOG "Added" line. Without it, `palette` changes meaning silently in 5.0: the same name and type, one entry fewer when the image has transparency, so an encoder that reads `result.palette` compiles and writes a broken GIF. With `entries` (the same bytes as 4.x `palette`) now, encoders move once, in 4.x, and the tag on `palette` points at something that works. It is new API in 4.x, a second exception. Recommended: yes.
2. **Deprecated overloads, or tags on options alone?** Recommended: overloads, since tags on options are invisible at the call sites that matter (above). The cost is declaration volume. A smaller form (`scope-steward`): overloads only for bare arrays and mapping `colorSpace`.
3. **Run-time warnings?** PRINCIPLES allows a warning for a call the next major rejects (bare arrays, `width`), once per code. Recommended: none, as in 4.4.0: deprecated names are not warnings (PRINCIPLES). The cost (`api-steward`): users in plain JavaScript, without a TypeScript-aware editor, see no sign before 5.0 but the CHANGELOG and the migration notes.

## Docs, tests

- docs/api.md: a **Deprecated** note on each entry in A and B, with its replacement; the options table marks `width` and mapping `colorSpace`.
- docs/migrating.md: "Preparing for 5.0", listing A, B and C with code before and after.
- README, guides, environments and demo: moved off everything in A (`buildSwatches` appears 35 times across README.md, guides.md, api.md, performance.md and environments.md; `clustering.quantize` 14; `width:` 20, some of them image objects, which stay). What is in B stays where it is the only 4.x way (handles, `clustering.chooseFrom`), with a line saying what replaces it in 5.0.
- CHANGELOG 4.5.0 "Deprecated".
- Tests: `test/api.test.js`'s deprecated list grows; a type test checks, through the language service, that each call shape in A is reported deprecated and that the clean forms are not, and that `typeof quantize` assignments, `Parameters<>` of every changed function and `onProgress` callbacks typed through each overload still compile; the `clustering.quantizeToIndices` function in the migration notes is a recipe test, checked against the method.

## Not in 4.5

- Running sliced calls one at a time (ROADMAP "5.0"). It would fix `Promise.all` with a `signal` running out of memory today, but changes when results arrive, so it is its own decision.
- Anything 5.0 adds that 4.x lacks (`Palette.size`, `clustering.maxColors`, `toJSON`): new API, not deprecations.

## Review (2026-12-10)

`roadmap-steward`, `api-steward`, `scope-steward` and `user-advocate` read the first draft. Applied above: the gaps in the tables (`invalid-handle`, the constructor forms, `MappingIndexOptions` and `CancelOptions`, required `width` and `height` on results), `buildSwatches` on the worker entry moved to table B (its 4.x replacement loads a second module on the thread the worker spares), the overload layout (four for `quantize`, the catch-all last, `this:` per method overload), what the overloads flag beyond call shapes, the migration order for `palette` and `colors`, a ready, tested function for `clustering.quantizeToIndices` with the two cases it missed, and a line in the CHANGELOG and README pointing at "Preparing for 5.0".

Verdicts and what stays open:

- `roadmap-steward`, concerns. **Conflict until recorded:** `entries` is a second exception where ROADMAP and PRINCIPLES say "except one"; if the maintainer takes question 1, both are amended in this change.
- `api-steward`, concerns. Overloads sound; no call that compiles today stops compiling. Yes to `entries`; overloads; no warnings, with the cost stated in question 3.
- `scope-steward`, trim. Yes to `entries`, as the last 4.x exception. **Disagrees on overload scope:** overloads only for bare arrays and mapping `colorSpace` (the shapes that break or change meaning), leaving `width` and `RawImage` without its size to the docs and to 5.0's error message; keep the docs rewrite to the README and guides. Rebuttal: `RawImage` without `width` is the commonest 4.x image object in the docs, and 5.0 rejects it; the image overload costs the same with or without it, since the clean overload must name the image type either way. `width` alone could go to the docs. The maintainer decides (question 2).
- `user-advocate`, build smaller. Yes to `entries` (GIF and palette-PNG writers fail silently without it); overloads; a ready function for `clustering.quantizeToIndices` (applied).
