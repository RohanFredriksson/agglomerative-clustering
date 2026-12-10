# Node backend review of the 5.0 surface (types only)

Code: /tmp/claude-0/s/034422429527/scratchpad/review/node/service.ts (compiles clean).

## Guesses vs reality
- buildClustering: guessed it does the expensive hierarchy and returns a reusable object. Right.
- buildPalette: guessed a one-shot "give me k colours". Right. Its doc says it is buildClustering plus getPalette(k).
- quantize / quantizeToIndices: guessed they return an image or an index image. Right. The ImageResult generic is nice.
- chooseFrom: guessed picking colours from a fixed list. Right, but it isn't relevant to me.
- Clustering / Palette as classes with .bytes: guessed .bytes is the thing to put in Redis. Right, and stated.
- init: guessed it preloads wasm. Right.
- createWorker vs the shared worker exports in /worker: guessed they are a worker thread (pool vs singleton). Right, but I could not tell what each one costs.

## Friction
1. The only compile errors were my own (no @types/node in the template, so I stubbed Buffer). The API itself gave none. The types are simple to satisfy.
2. The k bookkeeping is the one trap. With a count, k includes the transparent entry. With a palette, the entry is added after it. Cached path therefore needs the arithmetic below, and I had to infer it from comments on two overloads:
   const kPal = Math.min(req.colors - (wantsAlpha ? 1 : 0), clustering.maxColors);
   Getting this wrong gives 257 entries and a bad GIF. Nothing in the types stops it.
3. With a cached Clustering, there is no clustering.quantizeToIndices. I must call getPalette(k) and then re-map from the palette. That works, but is it identical to quantizeToIndices(image, k)? The comments don't say. The same-colour-space rule (the palette carries its space) looks fine.
4. A cache hit must still run quantize in the worker (the expensive hierarchy is skipped, but mapping is not). That is OK, just worth stating.
5. `transparent: wantsAlpha` on buildClustering is easy to forget. If the clustering is built without it and later mapped with transparent, are the colours of near-transparent pixels polluting the palette? Not stated. Also my cache key must include the transparent and colorSpace options; the types do not say the clustering depends on them, I only know because ClusteringOptions lists them.
6. IndexedImage is a union on indexBits. For k <= 256 it is always 8, but I still had to narrow it to get a Uint8Array for the encoder. A helper or an overload (k: number <= 256) would be nicer.
7. premultiplied?: F extends ... in RawImage with default F = ImageFormat distributes oddly; it compiled, but I'm not sure `{format: hasAlpha ? 'rgba':'rgb'}` plus `premultiplied: false` would. I just left it out. sharp's raw output is straight alpha, so that is correct.

## Liked
- Clustering.bytes plus new Clustering(bytes) with checksum and typed errors (invalid-clustering, unsupported-version) is exactly what a Redis cache needs; stale entries after an upgrade can be handled by catching and rebuilding.
- getPalette/getSwatches are synchronous and wasm-free, so I can read a cached clustering on the event loop cheaply.
- signal on every engine call, plus worker.terminate and Symbol.asyncDispose.
- ErrorCode plus `argument` allows a clean 4xx vs 5xx split.
- Image width/height required: no dither stripe bugs.
- Raw image shape matches sharp's output exactly.

## Missing for production
- Memory bounds: nothing says how much wasm heap a call uses per pixel, whether a worker holds memory after a large call, or what the max image size is. out-of-memory is a code but I don't know if the worker survives it or must be recreated. I had to add my own MAX_PIXELS.
- Pool: no worker pool. I built a naive round-robin of 4; that can queue a small request behind a huge one on the same worker (head-of-line blocking). Does a worker run calls serially? Unspecified in types. Does abort of a queued call skip it cheaply?
- Cache key guidance: no content hash of an image or of options. Fine for me, but what in Clustering identifies what it was built from? Would like a stable `options` echo in ClusteringInfo (precision, alpha are not in it; transparent and colorSpace are).
- Does `buildClustering` on a cache miss plus Redis write need a cap on Clustering.bytes size? Its size scales with unique colours (21 bytes per record); for a 16 MP photo that could be hundreds of MB. Undocumented in types. This matters for Redis.
- No way to estimate cost or time before running; no timeout option beyond AbortSignal (AbortSignal.timeout works, presumably).
- Mapping limit: palette over 256 entries for GIF/PNG-8 is on me.
- No dedicated error code for 'image too large'.

## Ambiguities
- Buffer: sharp returns a pooled Buffer with a non-zero byteOffset. Does the library respect byteOffset/length of a Uint8Array view? Surely, but the comment says only "data: Uint8Array".
- transfer: true on createWorker moves image buffers: it would detach my sharp Buffer, and with Buffer pool slices could detach the whole 8 KB pool slab or fail. I passed transfer: true without being sure; safer to leave it off and eat the copy. Also I hash the buffer before the call, which is required, because afterwards it's detached.
- Concurrency: is a shared worker safe for concurrent calls from many requests (queued)? Is the Engine on the main entry (not worker) blocking? The main entry returns Promises, but "runs the call in slices" only with onProgress/signal, so without them quantize likely blocks the event loop; I assumed so and used workers.
- invalid-argument: could be user input (4xx) or my bug (5xx). I map it to 400 but the sharp-sourced image is always valid, so truly it would be my bug. argument field helps only partly.
- Abort: if the client disconnects, does the worker call stop promptly and free memory?
- Clustering with transparent: pixels below cutoff are excluded, so getPalette(kPal) has no transparent entry; then I rely on quantizeToIndices to add it. I believe so.

## Rating: 7/10
Clean, small, well-typed, and the cache story (bytes in, bytes out, checked) is the best part; I would lose points for undocumented memory and concurrency behaviour (pool, worker memory after a big call, bytes size) and the easy-to-get-wrong k-with-transparency arithmetic, which are the very things a production service needs.
