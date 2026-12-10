# Data-scientist review (scipy/sklearn background)

## 1. First impressions / concept mapping
- buildClustering ~ scipy linkage(method='ward') run once; Clustering ~ the linkage matrix Z (stored as `bytes`). getPalette(k)/quantize(img,k) ~ fcluster(Z, k, 'maxclust') + centroids. buildPalette ~ linkage+fcluster+means in one call.
- chooseFrom(clustering, palette, k) has no sklearn analogue (subset selection).
- quantizeToIndices ~ labels_ (per-pixel label) plus cluster_centers_ (entries). quantize(img, palette) ~ KMeans.predict / Pillow Image.quantize(palette=).
- Guesses: mse[k-1] = within-cluster SSE / N (KMeans.inertia_/N); explained = 1 - SSE_k/SSE_1 (R^2, "variance explained"); weights = pixel counts per cluster (np.bincount(labels)); shares = weights/N; precision = bits per channel kept (like Pillow's coarse histogram / posterize).
- Reality per comments: mostly as guessed. Ward linkage is implied, never stated.

## 2. Script
/tmp/claude-0/s/034422429527/scratchpad/review/science/analyse.ts compiled on the first attempt (0 errors). So the type surface was not confusing for the happy path. Things I only could resolve by guessing (no compile error, but ambiguity):
- `info.mse` units: 8-bit RGB squared? per channel mean or sum over 3 channels? OKLab: raw OKLab units (0-1) or scaled? Needed to compare against sklearn's inertia_/N. My code `km.inertia / (width*height)` vs `info.mse[k-1]` may be off by 3x (per-channel mean) - docs do not say.
- `mse` is it affected by `precision` < 8 (grouped error is hidden in 4.x format notes, but here only 'precision' is typed)? Is mse/explained computed on the original pixels or the precision-reduced ones? Unknown.
- Index of `explained`: is explained[0] = 0 (k=1) and explained[maxColors-1] = 1? Is mse[maxColors-1] 0 (every distinct colour its own cluster)? With `noUncheckedIndexedAccess` every access needs `!`, mildly annoying (Float64Array).
- `explained` across colour spaces: not comparable between rgb and oklab for mse, but explained (a ratio) is; docs should say so. Which is the natural way to compare "RGB vs perceptual"? Nothing built in; I compare k at 95% and palettes by eye.
- Does 'oklab' palette `bytes` hold sRGB bytes (yes, "flat RGB") - so the comparison is easy, but nothing says whether the colour is the cluster mean in OKLab, then converted back.
- Palette `getPalette(k)` says "at most k colours": when would it be fewer? (images with fewer distinct colours; or duplicate 8-bit colours.) `getPalette(0)` / k > maxColors: throw or clamp? Unstated. `maxColors` itself: distinct colours (after precision)? Unstated.
- Swatches order vs Palette order: shares[i] aligns with palette colour i presumably; not stated. Sorted by share? "split order" is not intuitive; I had to sort myself.
- `weights` "alpha-weighted by default": for opaque photos fine; photos with alpha would give fractional pixels -> Float64Array makes sense.
- `quantizeToIndices` returns indices as Uint8/16/32 union; indexBits discriminated union is good, but `entries` vs `palette` vs transparent distinction is more than I need; for a non-transparent photo is entries.length === palette.bytes.length? Presumably.
- `ImageResult<RawImage<'rgba'>>`: `Omit<I,'data'>` carries `premultiplied?` - fine for savePng.
- `buildClustering(img, {colorSpace})` on `createWorker()`: await using works with lib esnext.disposable; fine. No mention that a worker is the right way to process a folder serially vs Promise.all parallelism (one worker = serial queue? unstated).

## 3. Friction (with code)
```ts
const i = info.explained.findIndex(e => e >= 0.95);   // typed array, findIndex fine
const k = i === -1 ? info.maxColors : i + 1;          // off-by-one convention is easy to get wrong
```
A `kForExplained(0.95)` helper (or a documented "explained[k-1]") would remove a classic off-by-one; mse[k-1] is documented but `explained` only says "at each k" (is it indexed the same way?). Elbow detection I wrote myself (chord-distance); nothing offered, which is fine.

Getting the palette plus shares requires Clustering.getSwatches(k), which "needs a v3 clustering" - a failure mode for stored clusterings only; invisible for ones I build.

K-means comparison: needs per-pixel labels for the *same* k: quantizeToIndices(image, k) gives them, so cluster agreement (ARI) is doable, but to get centroid-based inertia for the Ward palette I must recompute myself; no function "error of this palette on this image" (only the mse curve, which only covers the clustering's own cuts). Fine-tuning a Ward palette with a Lloyd step (Ward init for KMeans, a well-known trick) is hard: I can get Palette.bytes, but there is no centroid refit.

## 4. What I liked
- Clustering is one expensive build then O(k) reads: exactly linkage-then-fcluster at multiple k. Reads are synchronous and work offline from bytes; stored `bytes` is great for caching 1000 photos.
- ClusteringInfo with mse and explained arrays as Float64Array - directly usable for elbow/R^2, no recomputation.
- Palette carries colorSpace so mapping is consistent without remembering to pass it (sklearn pitfall).
- Required width/height, errors with code/argument, typed unions for IndexedImage.
- Options guard: width option removed; excess-property check caught my probe.

## 5. What is missing
- The merge tree itself: no linkage matrix (children, distance/height, size) export, so no dendrogram, no scipy-style `fcluster(criterion='distance')` (cut at a cost threshold), no `cophenet`. getClusteringInfo gives per-k mse only; merge costs per step (Ward distance) are what scipy's Z[:,2] is. A `costs` array would enable "stop when the next merge costs > t" and gap-statistic style k choices.
- Per-pixel labels for a k as a first-class result: quantizeToIndices works but also does the palette stuff; fine, but labels for a *palette cut at k from a stored clustering* (no re-cluster) needs quantizeToIndices(image, clustering.getPalette(k)), which re-maps by nearest colour and so may differ from the tree's actual cut membership (nearest-palette vs. cluster membership: not the same as fcluster labels). Not stated that they are.
- Palette -> error: `mse(image, palette)` for comparing against k-means or other quantizers' palettes (Pillow, sklearn). Without it I compute in JS on my own.
- Cluster sizes/centroids in the original space for k that a user asks, in the *perceptual* space (e.g. OKLab values of palette colours, or a deltaE function) are not exposed; I need my own sRGB->OKLab to compare perceptual error across spaces.
- No batch/aggregate: merging histograms across images for a shared palette over a whole product catalogue (clustering many images at once) - only per image.
- Seeded determinism statement (Ward is deterministic - nice, say so; Pillow median cut/k-means vary).

## 6. Ambiguities to fix in docs/comments
1. Units/normalisation of `mse` (per pixel? per channel? RGB 0-255 or OKLab raw?).
2. Whether `explained[k-1]` mirrors `mse[k-1]` and the baseline (k=1 variance): "explained" definition.
3. `getPalette(k)` out-of-range k behaviour and "at most k".
4. Order of colours in Palette/Swatches (split order = by merge significance; not by share).
5. What `precision` does (bits kept per channel? changes the mse base?).
6. `maxColors` meaning.
7. Whether quantize(image, palette) uses OKLab matching when palette.colorSpace === 'oklab' (comment says so in MappingOptions, ok) and what a plain Uint8Array palette's space is (rgb).
8. Is ImageData input premultiplied: canvas ImageData is straight; fine.

## Rating: 8/10
Maps cleanly onto linkage/fcluster; compiled first time; the mse/explained curve is exactly what I needed. Lost points for unstated metric definitions and no access to merge heights/tree or palette-error evaluation, which a data scientist wants for k selection and k-means comparison.
