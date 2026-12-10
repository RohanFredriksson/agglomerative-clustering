# Pixel-art tool review (5.0 surface)

## Guesses from names (before reading the comments)
- buildClustering: expensive pass, returns a reusable object. buildPalette: shortcut. quantize: image to image. quantizeToIndices: image to indexed (what GIF needs). chooseFrom: unclear; the comment ("threads, bricks") says it picks a subset of a fixed palette. Not relevant to me, though "fit a 4-colour handheld palette to the image" might have been a use.
- palette: a Palette value (flat RGB). colors/k: how many. entries: guessed "palette entries", which I would have taken to be the same as palette. It is not: it includes the transparent slot. Only the comment says so.
- transparent: guessed "preserve alpha". Reality: a cutoff (true = 128); below it, pixels go to an extra entry.

## Compile
Compiled first try with no errors, so nothing was found by compiler friction. All my doubts are semantic and are listed below.

## Friction (design-level)
1. Shared palette across frames has no API. Code: `stack(frames)` glues frames into one tall RawImage so buildClustering sees all of them. It works, but every animation user will have to find this trick. A `buildClustering(images[])` or a documented recipe would help.
2. Transparent slot arithmetic. quantizeToIndices(img, k) counts the transparent entry in k. quantizeToIndices(img, palette) appends it. So the same `transparent: true` means k-1 colours in one form and N+1 entries in the other. My shared palette uses getPalette(colors), then the entry is appended: up to 255 colours for GIF, but the UI "N colours" slider doesn't say whether N includes transparency. Easy to get wrong at 256 (getPalette(256) then +1 gives 257, which is indexBits 16, and my code throws).
3. Per-frame consistency of transparency. If one frame has no pixels below the cutoff, does it still get the extra entry and a non-null transparentIndex? The types allow null. I wrote a check that frames agree, and I don't know whether it can fail in practice. For a shared-palette GIF this is the main risk.
4. `transparent` appears in ClusteringOptions (leave pixels out) and IndexOptions (an entry), and for the k form both apply. In my sharedPalette I pass `transparent: true` to buildClustering. I believe that is right (it keeps transparent pixels from pulling colours), but the description "leave pixels out" versus the default alpha: 'weight' overlap is murky.
5. Preview: quantize(frame, palette) returns ImageData for ImageData input, good. But for live preview with k, each slider move re-clusters. I used buildClustering once plus getPalette(k) (sync, nice), then quantize(frame, palette). The k form of quantize doesn't take a Clustering, so I do two calls. Fine, and the sync getPalette is a strong point. Slider drags for k are cheap; dither drags re-map only.
6. Fixed palette colour space: `new Palette(bytes, 'rgb')`. Fine, but for a retro palette it is not clear which is better for matching. The options type says colorSpace belongs to the palette, so there is no way to override per call. OK.
7. Persistence: `JSON.stringify(palette)` and `new Palette(saved)` work; the overloaded constructor is nice. A Clustering cannot be JSON-stringified (throws, deliberate); I'd store `.bytes` in IndexedDB.
8. `premultiplied?: F extends 'rgba'|'bgra' ? boolean : false` with a generic default: assigning `premultiplied: false` to RawImage<'rgba'> worked. ImageData from canvas is not premultiplied; I assumed ImageData needs no flag.

## Liked
- Palette as a class with toJSON and a saved-form constructor: persistence is trivial.
- Sync Clustering reads (getPalette, getSwatches) so slider-driven k is instant.
- entries vs palette split on IndexedImage: exactly what a GIF encoder needs.
- Types are tight: DitherOptions union forbids steps on non-ordered; unknown keys error.
- isCodedError with `argument`.

## Missing
- Multi-frame / shared clustering (see 1).
- Quantize with a Clustering plus k directly, without a second call and a Palette.
- A way to ask "dither strength default" values; no documented defaults for strength and steps in the types.
- Transparent-index placement guarantee (always palette.size?). GIF encoders also like a power-of-two table size, left to me.
- Nothing for GIF frame diffing (not this library's job).

## Ambiguities (unsure my code is right)
- Does `transparent: true` in quantize (non-index) matter at all? MappingOptions has no `transparent`, so mapped ImageData keeps alpha as is? Unknown how partially transparent pixels render in preview.
- Whether preview with a fixed palette preserves alpha, and whether quantize with a count ignores `transparent` (type allows it via ClusteringOptions).
- `createWorker({transfer:false})`: whether frames are copied each call (cost for 60 previews/s).
- Whether Clustering instance survives crossing the worker boundary (I keep it on the main thread; the Clustering returned by worker.buildClustering is presumably a plain Clustering).
- Whether `signal` rejects a stale preview and leaves the worker usable.
- ordered dither on a 2-colour palette: steps default?

## Rating: 8/10
Clean, compact, type-safe API that composed first time; points off for the missing multi-frame story and the confusing transparent/k/entries accounting.
