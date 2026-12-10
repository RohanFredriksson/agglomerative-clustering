# Wrapper review (5.0 surface), TypeScript library author view

Code: /tmp/claude-0/s/034422429527/scratchpad/review/wrapper/{service,main,worker,json,errors,probes}.ts. Compiles clean (strict, noUncheckedIndexedAccess, skipLibCheck false).

## Compile errors that came from the API types
None in the real wrapper. The only errors were my own (`Buffer` without node types). Intentional probes (probes.ts):
- `quantize(raw, k as number|PaletteLike, {precision:4})` -> TS2769, "No overload matches", 3 overload errors; the message ends at overload 3's "precision does not exist in MappingOptions", which is confusing. A wrapper taking `number | PaletteLike` must branch or lean on the third overload, which is typed MappingOptions only.
- `quantize(raw, pal, {precision:4})` correctly errors on literals. But in my adapter `apply(i, k: number|PaletteLike, o?: QuantizeOptions)` compiled: a non-literal QuantizeOptions is assignable to MappingOptions, so clustering options with a palette pass the types and fail only at runtime (invalid-argument). Overload 3 is a hole for any generic wrapper.
- `RawImage = {format:'rgb', premultiplied:true}` compiles (the conditional `F extends ...` distributes over the default union), so the "true on rgb is an error" rule is runtime only for non-generic RawImage.

## Type-level friction
```ts
// I had to re-declare the engine to make main and worker share one adapter:
quantize: typeof import('agglomerative-clustering').quantize;
```
- `Engine` is exported from worker.d.ts but not from the main entry, so I cannot write `fromEngine(main)` against a library-provided type; I used `typeof import(...)`. Export `Engine` from the main entry (worker already needs it).
- `ImageResult<I>` conditional: `ImageResult<ImageLike>` gives a union; `never` for unknown image-likes. Generic wrapper methods need `<I extends ImageLike>` everywhere. Fine, but my interface can't be implemented by a k-means that returns a different shape without copying the conditional.
- `PlatformImageData` is `never` without DOM lib, so `ImageLike` silently collapses to RawImage. Acceptable, documented.
- `ClusteringOptions extends ProgressOptions` mixes cancellation with algorithm parameters. A second algorithm cannot reuse `ClusteringOptions` (colorSpace, precision, alpha are specific to this one) without inheriting them; I want `ProgressOptions` and `ImageLike` split from algorithm options. They are separate exports, so OK.
- No exported `Colors = number | PaletteLike` alias; the repeated union is why overload 3 exists.

## Serialisation
- Good: `Palette.toJSON()` and the `new Palette({bytes, colorSpace})` round trip; `Clustering.bytes` for the database; `new Clustering(Uint8Array)` validates and throws coded errors; `colorSpace`/`maxColors` are readable without WASM, which gives me cache keys.
- `JSON.stringify(clustering)` throws (`toJSON(): never`). Deliberate, but it breaks any generic response serialiser, and the failure is runtime. `ClusteringInfo` and `Swatches` have Float64Array fields, which stringify as objects of index keys, so I had to convert (infoToJson). Add `toJSON()` to those (arrays), or document it.
- Palette `toJSON` gives number[]; the saved-form constructor takes `ArrayLike<number>`, but JSON from the wire is `unknown` and I cast. A static `Palette.isSaved(x)` or a parse function would help.
- `Clustering` constructor takes `Uint8Array | {bytes}`; base64 from a DB is my job. Fine.
- No stable hash/ID of a clustering; I compute my own (the checksum is in the header but not exposed).
- Palette from a worker structured clone: constructor accepts "a structured clone of a Palette", good. But is `instanceof Palette` true after postMessage? Types do not say.

## Error model
- `isCodedError` + exhaustive `switch` over `ErrorCode` with `never` worked and gives me a compile break when a code is added: excellent for me, but then adding a code is a type-level break for exhaustive consumers. State that the union may grow (minor), or I will break on 5.x.
- Mapping: invalid-argument 400, invalid-clustering 422, unsupported-version 409/422, out-of-memory 413/507, wasm-load-failed 503, worker-terminated 503, worker-failed 500. I'd like `retryable` semantic hints, and a way to tell an `unsupported-version` stored in my DB (my data problem) from a client upload (client problem): `argument: 'clustering'` covers it.
- Aborts reject with `signal.reason` (any value, not coded). My mapper needs a separate path (I guessed DOMException AbortError). The type is `unknown` territory; document that aborts are not CodedError.
- `ErrorArgument` includes `options.${string}`, which is fine for a message, bad for exhaustive matching. `argument` on `colorSpace` plus `options.colorSpace`: two ways?
- `CodedError` is an interface only: no exported class, so `instanceof` is impossible, but `isCodedError` covers realm issues.

## Worker/main parity
- Genuinely good: `Engine` is the same seven functions; one adapter served both with zero casts. `AgglomerativeWorker extends Engine`, `[Symbol.asyncDispose]`.
- Differences I noticed: main `init(InitOptions)` vs worker's shared `init(SharedInitOptions)`; worker has `terminate()`, which main lacks (my `close` is a no-op there). `createWorker` returns an object with `init` typed on Engine without `script`.
- `transfer: true` detaches the caller's image buffers, yet the call signature `image: ImageLike` has nothing marking that. A wrapper that caches an image after the call breaks silently. Consider a distinct type or doc on it.
- Onprogress callbacks and `signal` across the worker: types identical, hidden cost (messages). Fine.
- A `Clustering` returned from the worker is the same class with synchronous reads on the main thread: very pleasant. Large-bytes cost is not typed.

## Extensibility concerns
- Functions are named for this algorithm's products (`buildClustering`); a k-means alternative has no clustering hierarchy, so `Clustering.getPalette(k)` for all k does not map. My `PaletteService` has to lie or expose `cluster` as optional. Not the library's fault, but the common-interface part of the surface is `buildPalette`/`quantize`/`quantizeToIndices` only.
- `ClusteringOptions` is closed (unknown keys = runtime errors), and new options on a minor are additive, but a new `AlphaMode` or `ColorSpace` member is a break for my exhaustive switches (I mirror them). The exported readonly lists (`colorSpaces`) help me validate API input from them.
- Format version 3 fixed in `formatVersion: number` (not literal `3`), so I can't type-gate stored versions. Rows I store have no version column unless I read `bytes[1]`; expose `Clustering.formatVersion`.
- Image formats: adding e.g. 'gray' widens `ImageFormat`; my switch breaks (same thing).
- `IndexedImage` discriminated by `indexBits` is good; adding 'indexBits: 4' is breaking for narrowers.
- `quantize` overload ordering means adding a third argument form later (e.g. a `Clustering` as colors) adds overloads that make my union adapter ambiguous.

## Liked
- Classes with real fields (`bytes`, `colorSpace`, `size`), one engine in two places, sync reads, coded errors with `argument`, exhaustible code union, `toJSON(): never` as a loud failure, Swatches with `shares`, frozen name lists, `await using`.

## Missing
- Exported `Engine` on main; `Colors` alias; `formatVersion` on Clustering; `toJSON` on Info/Swatches; a documented abort error type; an API to estimate memory or cost of a call (for HTTP 413 decisions before sending); progress options have no throttle; no way to cancel `init`; no ESM/CJS note in the types; a typed `Palette.equals`/hash for cache keys.

## Rating: 8/10
Compiles first try and the main/worker parity is the real win. Points lost for the `quantize` overload-3 hole (clustering options with a palette typecheck as a union), non-JSON-safe Info/Swatches, and unstated growth rules for the closed unions.
