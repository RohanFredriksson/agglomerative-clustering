# 4.5: deprecate what 5.0 removes

Date: 2026-12-10. Status: draft, for review.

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
| `buildSwatches(image, k, options)` (both entries) | `(await buildClustering(image, options)).getSwatches(k)` | Same swatches: `getSwatches` cuts the same clustering. On the worker entry the cut needs the main entry loaded on the calling thread in 4.x (`Clustering` methods reject with `wasm-load-failed` without it); in 5.0 cuts are plain JavaScript. |
| `clustering.quantize(image, k, options)` | `quantize(image, await clustering.getPalette(k), options)` | The palette carries the clustering's space, so it maps the same. |
| `clustering.quantizeToIndices(image, k, options)` | `quantizeToIndices(image, await clustering.getPalette(n), { transparent: info.transparent, ...options })`, with `n` = `k - 1` when the image has pixels below the cutoff, else `k` | Identical indices, palette and `transparentIndex` on opaque, binary-alpha and soft-alpha images at k = 2, 16, 255 and 256, dithered (a scratch check through `dist/`; becomes a test). Always cutting `k - 1`, the 5.0 rule ("a GIF from a stored clustering cuts 255"), differs only on opaque images, by one colour. |
| The `width` option | `{ data, format, width, height }` | Works since 3.0. |
| `colorSpace` on mapping: `quantize(image, palette)`, `quantizeToIndices(image, palette)`, the `…WithPalette` functions, `clustering.quantize*`, the handles' mapping methods | `new Palette(bytes, space)`: a palette says where it matches | Works since 3.0. `colorSpace` stays on `quantize(image, k)` and `quantizeToIndices(image, k)` (it clusters) and on `chooseFrom` (its scoring space). |
| Bare `Uint8Array` images | `{ data, format: 'rgba', width, height }` | Works since 3.0. |
| `RawImage` without `width` and `height` | the same object with both | 5.0 requires both. |

### B. Replaced only in 5.0

| 5.0 removes | The tag says |
|---|---|
| `worker.cluster`, `worker.load`, `ClusteringHandle`, `LoadedClusteringHandle` (and their methods, `release` included) | Removed in 5.0, where every worker call takes the image and a palette or clustering, with no handles. In 4.x the nearest is `worker.buildClustering(image)`, a cut on the calling thread (main entry), and `worker.quantize(image, palette)`, which sends the image again each time (ROADMAP "5.0": handles are deprecated once a 4.x release has a replacement, "or else noted as removed in 5.0 in the 4.x docs"; this does both, pointing at the nearest 4.x calls). |
| `clustering.chooseFrom(palette, k)`, `handle.chooseFrom`, `loaded.chooseFrom` | Becomes `chooseFrom(clustering, palette, k)` in 5.0, on both entries. |
| `IndexedImage.palette` | Renamed `entries` in 5.0, where `palette` means the colours without the transparent entry. Unless question 1 adds `entries` now, it can only point to 5.0. |
| `IndexedImage.colors` | Renamed `palette` in 5.0. |

### C. Not expressible in the types: docs only

These change in 5.0 without a name to tag. They go in a new "Preparing for 5.0" section of docs/migrating.md, each with what to do now, and in the CHANGELOG:

- `Clustering` and `Palette` become classes with `.bytes`, not `Uint8Array`s: code that writes one to a file or indexes it reads `.bytes` in 5.0.
- The cuts (`getPalette`, `getSwatches`, `getClusteringInfo`) become synchronous: `await` on them keeps working; `.then` doesn't.
- Every `init` settles when the module is ready.
- On a page's main thread every call slices by default, and sliced calls run one at a time in call order.

## How the types mark them

Tags on names (functions, methods, interfaces, fields) work as usual: editors strike through every use.

Tags on options don't reach users. Measured with TypeScript 5.9.3's language service (a scratch check): `@deprecated` on an option is reported where code reads the property, but not where a call writes it in an object literal, which is how options are given (`quantize(image, palette, { colorSpace: 'oklab' })` is not flagged). So the call shapes in table A that are about arguments (mapping `colorSpace`, `width`, bare `Uint8Array`, `RawImage` without its size) are marked with **a deprecated overload**: each image function gets a first overload that takes only what 5.0 takes (an `ImageData`, or a `RawImage` with `width` and `height`; options without `width` or, when mapping, `colorSpace`), and a second, `@deprecated`, that takes everything 4.x does. In the same check, a call with `{ colorSpace }` on a palette and a call with a bare `Uint8Array` resolved to the deprecated overload and were reported (diagnostic 6387); clean calls, and an options object held in a variable, were not. No call that compiles today stops compiling: the second overload is today's signature.

Cost: one more overload per image function and method in both `.d.ts` files, about 20 declarations, and the API snapshots change. Option types gain 5.0-shaped variants (`MappingOptions` without `colorSpace` and `width`); the existing names keep their current shape.

## Questions for the maintainer

1. **Add `IndexedImage.entries` in 4.5?** Without it, `palette` changes meaning silently in 5.0: the same name and type, one entry fewer when the image has transparency, so an encoder that reads `result.palette` compiles and writes a broken GIF. With `entries` (the same bytes as 4.x `palette`) now, encoders move once, in 4.x, and the tag on `palette` points at something that works. It is new API in 4.x, a second exception. Recommended: yes.
2. **Deprecated overloads, or tags on options alone?** Recommended: overloads, since tags on options are invisible at the call sites that matter (above). The cost is declaration volume.
3. **Run-time warnings?** PRINCIPLES allows a warning for a call the next major rejects (bare arrays, `width`). Recommended: none, as in 4.4.0: deprecated names are not warnings (PRINCIPLES), and a warning on every bare-array call in a hot loop is noise the types already say.

## Docs, tests

- docs/api.md: a **Deprecated** note on each entry in A and B, with its replacement; the options table marks `width` and mapping `colorSpace`.
- docs/migrating.md: "Preparing for 5.0", listing A, B and C with code before and after.
- README, guides, environments and demo: moved off everything in A (`buildSwatches` appears 35 times across README.md, guides.md, api.md, performance.md and environments.md; `clustering.quantize` 14; `width:` 20, some of them image objects, which stay). What is in B stays where it is the only 4.x way (handles, `clustering.chooseFrom`), with a line saying what replaces it in 5.0.
- CHANGELOG 4.5.0 "Deprecated".
- Tests: `test/api.test.js`'s deprecated list grows; a type test checks, through the language service, that each call shape in A is reported deprecated and that the clean forms are not; a parity test for the `clustering.quantizeToIndices` replacement.

## Not in 4.5

- Running sliced calls one at a time (ROADMAP "5.0"). It would fix `Promise.all` with a `signal` running out of memory today, but changes when results arrive, so it is its own decision.
- Anything 5.0 adds that 4.x lacks (`Palette.size`, `clustering.maxColors`, `toJSON`): new API, not deprecations.
