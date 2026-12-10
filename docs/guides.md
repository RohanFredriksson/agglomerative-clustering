# Guides

Recipes by task. For what each function and option does, see the [API reference](api.md); for setting up a bundler, framework or runtime, see [Environments](environments.md).

- [Decoding image files](#decoding-image-files)
- [Swatches and choosing a palette size](#swatches-and-choosing-a-palette-size)
- [GIFs and palette PNGs](#gifs-and-palette-pngs)
- [Animated GIFs and sets of images](#animated-gifs-and-sets-of-images)
- [Live video and camera frames](#live-video-and-camera-frames)
- [Workers](#workers)
- [Storing clusterings](#storing-clusterings)
- [Fixed palettes: e-ink, thread, bricks](#fixed-palettes-e-ink-thread-bricks)
- [Batches of images](#batches-of-images)
- [Converting the output](#converting-the-output), with [hex swatches, heaviest first](#heaviest-first)
- [Moving from color-thief, node-vibrant, image-q or get-image-colors](#moving-from-color-thief-node-vibrant-image-q-or-get-image-colors)

## Decoding image files

The library takes decoded pixels, not files: the bytes of a PNG or JPEG are rejected with an error that names the format. Decoding is left to the tools that do it well, so the library has no decoder and no dependency on one. Use the one for your environment:

<!-- Measured in bench/spikes/decoding/ (results-node.txt, results-browser.txt, results-browser-worker.txt, results-edge.txt, results-guide-recipes.txt) on photos as PNG, JPEG, WebP, AVIF and GIF, an EXIF-rotated JPEG, a Display P3 JPEG, palette, grey, 1-bit and 16-bit PNGs, an alpha ramp, a 12 MP JPEG and two-frame GIF and WebP animations. The sharp and edge recipes are also tested in test/recipes.test.js; the browser recipe is measured in Chromium only, not tested. -->

| Where | Decoder | Handles |
|---|---|---|
| Node | [sharp](https://sharp.pixelplumbing.com/) | everything below, including orientation and colour profiles |
| Browsers | `createImageBitmap` | what the browser can show, including orientation and colour profiles (measured in Chromium) |
| Node, without native modules | [pngjs](https://github.com/pngjs/pngjs) (PNG) and [jpeg-js](https://github.com/jpeg-js/jpeg-js) (JPEG), both pure JavaScript | pngjs: PNGs of every colour type and bit depth, expanded to 8-bit RGBA (16-bit scaled down); jpeg-js: JPEGs; neither applies orientation or colour profiles |
| Edge runtimes such as Cloudflare Workers | [jsquash](https://github.com/jamsinclair/jSquash) (the Squoosh app's decoders, in WebAssembly) and [omggif](https://github.com/deanm/omggif) | PNG, JPEG, WebP and GIF, including orientation; not colour profiles |

Each gives straight 8-bit RGBA whenever it decodes the file, so `format: 'rgba'` is right whatever the file holds (grey, palette, 1-bit or 16-bit PNGs). BMP, TIFF and HEIC files, which the library's error also recognises, weren't measured here: check your decoder's documentation (Chromium can't decode HEIC).

pngjs and jpeg-js are in the table from their own documentation and source, not measured here:

```js
import { PNG } from 'pngjs';
import jpeg from 'jpeg-js';

const png = PNG.sync.read(pngBytes);                          // data: RGBA, 8 bits per channel
const fromPng = { data: png.data, format: 'rgba', width: png.width, height: png.height };

const decoded = jpeg.decode(jpegBytes, { useTArray: true });   // data: a Uint8Array of RGBA (formatAsRGBA is on by default)
const fromJpeg = { data: decoded.data, format: 'rgba', width: decoded.width, height: decoded.height };
```

**In Node**, with sharp:

```js
import sharp from 'sharp';
import { buildClustering } from 'agglomerative-clustering';

async function decodeImage(input) {
    const { data, info } = await sharp(input)        // a path, a Buffer or a Uint8Array
        .rotate()                                     // apply the EXIF orientation
        .ensureAlpha()                                // always 4 channels; sharp already gives 8-bit sRGB
        .raw()
        .toBuffer({ resolveWithObject: true });
    return { data, format: 'rgba', width: info.width, height: info.height };
}

const swatches = await (await buildClustering(await decodeImage('photo.jpg'))).getSwatches(6);
```

**In a browser**, from a `File`, a `Blob` or a `fetch` response's `blob()`. It runs in a worker too, where `OffscreenCanvas` also exists:

```js
async function decodeImage(blob) {
    const bitmap = await createImageBitmap(blob);
    const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
    const context = canvas.getContext('2d', { willReadFrequently: true });
    context.drawImage(bitmap, 0, 0);
    bitmap.close();
    return context.getImageData(0, 0, canvas.width, canvas.height);
}
```

The `ImageData` it returns goes straight to any function. On the page, decoding a 12-megapixel JPEG this way blocked it for up to 75 ms in Chromium; in a worker, for no task over 50 ms. So for large images, decode in a worker of your own that imports the main entry and does the clustering there too, and the pixels never cross to the page. Leave out `premultiplyAlpha: 'none'`: the canvas premultiplies anyway, and it added about 25 ms.

**On edge runtimes**, which have neither native modules nor a canvas. This is written for Cloudflare Workers, where Wrangler imports a `.wasm` file as a compiled module; other runtimes import them as they do the library's own ([Environments](environments.md#deno-bun-and-cloudflare-workers)):

```js
import decodePng, { init as initPng } from '@jsquash/png/decode.js';
import decodeJpeg, { init as initJpeg } from '@jsquash/jpeg/decode.js';
import decodeWebp, { init as initWebp } from '@jsquash/webp/decode.js';
import pngWasm from '@jsquash/png/codec/pkg/squoosh_png_bg.wasm';
import jpegWasm from '@jsquash/jpeg/codec/dec/mozjpeg_dec.wasm';
import webpWasm from '@jsquash/webp/codec/dec/webp_dec.wasm';
import { GifReader } from 'omggif';

const ready = Promise.all([initPng(pngWasm), initJpeg(jpegWasm), initWebp(webpWasm)]);

async function decodeImage(bytes) {
    await ready;
    const ascii = (start, text) => String.fromCharCode(...bytes.subarray(start, start + text.length)) === text;
    let image;
    if (ascii(1, 'PNG')) {image = await decodePng(bytes.slice().buffer);}
    else if (bytes[0] === 0xFF && bytes[1] === 0xD8) {image = await decodeJpeg(bytes.slice().buffer, { preserveOrientation: true });}
    else if (ascii(0, 'RIFF') && ascii(8, 'WEBP')) {image = await decodeWebp(bytes.slice().buffer);}
    else if (ascii(0, 'GIF')) {
        const gif = new GifReader(bytes);
        const data = new Uint8Array(gif.width * gif.height * 4);
        gif.decodeAndBlitFrameRGBA(0, data);
        return { data, format: 'rgba', width: gif.width, height: gif.height };
    } else {throw new Error('Unsupported image format: send PNG, JPEG, WebP or GIF');}
    return { data: new Uint8Array(image.data.buffer), format: 'rgba', width: image.width, height: image.height };
}
```

Under `wrangler dev`, a 768×512 image decoded in 4–20 ms, and a 12-megapixel JPEG in 139 ms (swatches with `precision: 6` then took about 400 ms more). The worker, with the library, came to 290 KB gzipped. Leave out the decoders you don't need; AVIF is `@jsquash/avif`, about 330 KB more gzipped.

**What to watch for:**
- **RGB bytes passed bare are an error.** sharp's plain `.raw()` gives RGB for a JPEG; a bare `Uint8Array` is read as RGBA, and the palette comes out wrong whenever the length happens to be a multiple of 4. Keep `.ensureAlpha()`, or pass `{ data, format: 'rgb', width, height }`. The library throws `invalid-argument` when it sees this. It recognises RGB and grey from how the bytes look, so it can miss flat or graphic grey and some one-channel images: always pass grey expanded to RGBA.
- **Decoders that return the file's own layout.** fast-png (good for writing palette PNGs, [below](#gifs-and-palette-pngs)) returns palette indices, 1 or 2 channels, 16-bit `Uint16Array`s and 1-, 2- and 4-bit rows still packed, as the file stores them. None of these is RGBA, and passed without `width`, some are accepted with no error. To read PNGs, use a decoder that expands them: the ones above, or pngjs in Node. To keep fast-png, see [below](#keeping-fast-png). The library rejects grey bytes passed bare with an `invalid-argument` error, but only when they look like grey: it can miss flat or graphic grey and some one-channel images, so always pass grey expanded to RGBA.
- **Animations give their first frame** with sharp and in Chromium, and with omggif for a GIF on the edge; an animated WebP fails to decode on the edge (jsquash's "Decoding error"). For one palette across the frames, see [Animated GIFs and sets of images](#animated-gifs-and-sets-of-images).
- **Colour profiles on the edge.** jsquash ignores a file's embedded profile, so a Display P3 photo (from recent iPhones and Macs) gives somewhat duller colours: its palette fitted the photo 1.47 times worse in mean squared error. sharp and browsers convert to sRGB.
- **Partly transparent pixels in browsers** are stored premultiplied inside the canvas, so their colours are rounded on the way out: a pixel of alpha 3 can come back noticeably off. They count by their opacity, so palettes barely change (1.01 times the error on an alpha ramp), but mapped output shows it at faint edges. sharp and jsquash return them exactly.
- **Cap the size before decoding untrusted uploads** ([Performance](performance.md)): sharp's `limitInputPixels`, or the width and height in the file's header.

### Keeping fast-png

To keep fast-png's `decode()`, turn its result into an image the library takes, and refuse what that can't cover (palette PNGs, which come back as indices plus a `palette`, and rows below 8 bits, which stay packed). It shifts 16-bit files down to 8 bits (`>> 8`, keeping each sample's high byte):

```js
function fastPngToImage({ data, width, height, channels, depth, palette }) {
  if (palette || depth < 8) throw new Error('needs a decoder that expands palette and packed PNGs (pngjs)');
  if (depth === 16) data = Uint8Array.from(data, (v) => v >> 8); // 16-bit samples: keep each one's high byte
  if (channels === 4) return { data, format: 'rgba', width, height };
  if (channels === 3) return { data, format: 'rgb', width, height };
  const out = new Uint8Array(width * height * 4);
  for (let p = 0; p < width * height; p++) {
    out[4 * p] = out[4 * p + 1] = out[4 * p + 2] = data[p * channels];
    out[4 * p + 3] = channels === 2 ? data[p * 2 + 1] : 255;
  }
  return { data: out, format: 'rgba', width, height };
}
```

<!-- bench/spikes/bare-grey/recipe.mjs → results-recipe.txt -->
Expanding grey takes about 45–52 ms at 12 megapixels. There is no grey format to pass instead.

## Swatches and choosing a palette size

```js
import { buildClustering } from 'agglomerative-clustering';

// Cluster once, then cut it as often as you like (well under a millisecond each)
const clustering = await buildClustering(image);
const { palette, weights, shares } = await clustering.getSwatches(8);
// palette: flat RGB bytes, weights: pixels per colour, shares: each colour's share of the image (they sum to 1)
const five = await clustering.getSwatches(5);
```

How many to ask for: 5 to 8 for a set of swatches to show. To *pick* from them (an accent colour, a theme), ask for 12 to 16: a small vivid area, such as a red sign in a street scene, only gets a colour of its own once the bigger areas have been split. Each colour is the average of its cluster, so it is a little less saturated than the image's most vivid pixels, and a white background comes back as a near-white such as `[254, 254, 254]` rather than exactly `#ffffff`. On a smooth single-hue photo no colour has a large share (the shares fall as `k` grows), so judge the heaviest swatch against the others, not by a fixed share. See [Picking colours from swatches](#picking-colours-from-swatches). For hex strings and the largest share first, see [Heaviest first](#heaviest-first).

### Choosing a palette size

To let the image decide how many colours it needs, set a ceiling on the error, not on a share of the variance. `getClusteringInfo()` gives the mean squared error at every size, so the smallest palette under an error is one call away:

```js
// The smallest palette whose error is at most `rms` (root mean squared, per channel), up to `most` colours.
async function sizeForError(clustering, rms, most = 256) {
  const { mse } = await clustering.getClusteringInfo();
  const k = mse.findIndex((m) => Math.sqrt(m) <= rms) + 1;   // 0 when no size gets that low
  return Math.max(1, Math.min(k || mse.length, most));
}

const k = await sizeForError(clustering, 8);   // looks reduced, but fine
```

<!-- bench/spikes/palette-size/rules.mjs → results-rules.txt; search.mjs → results-search.txt; monotone.mjs → results-monotone.txt -->
- **The setting is yours.** In 8-bit RGB units, 5 keeps an image close to the original (a mean ΔE2000 of 1.2 to 3.5 once mapped, about 2.5 typically) and 8 looks reduced but fine (2 to 5.2, about 4). In an OKLab clustering `mse` is in OKLab units: use about 0.008 and 0.015. On 24 Kodak photos and three synthetic images, mapped without dithering, the size it picked was on average within a factor of 1.3 to 1.5 of the smallest that reaches that ΔE, and within about 3 at worst. These settings were measured without dithering; for dithered output, judge by eye or use `sizeForScore` below.
- **The cap** keeps the answer to what the output can hold: 256 for a GIF or palette PNG. Wide gradients can ask for more (an HSV gradient needed 286 for ΔE 2.5). With `precision` below 8 the error never reaches 0, so a setting too low for the image gives the largest size: `maxColors` or the cap, whichever is smaller.
- **`explained` is a different measure.** It is the share of the image's own variance, so one target asks a smooth photo for far more colours than it needs and a busy one for too few: `explained ≥ 0.99` gave one Kodak photo 83 colours where 7 reach ΔE 2.5, and was up to 28 times off. An elbow in the curve does worse: it picked 2 to 9 colours whatever the image held.

To reach a target on the mapped image itself, by a score you choose, search the sizes. Each step maps the image once:

```js
import { quantize } from 'agglomerative-clustering';

// The smallest palette whose mapped image scores at most `target`, up to `most` colours. `score(original, mapped)`
// compares two RGBA byte arrays, lower is better (a mean ΔE2000 from a colour library, say). `image` is ImageData or
// { data, format: 'rgba', width, height }.
async function sizeForScore(clustering, image, score, target, most = 256) {
  let low = 1, high = Math.min(most, (await clustering.getClusteringInfo()).maxColors);
  while (low < high) {
    const k = (low + high) >> 1;
    const mapped = await quantize(image, await clustering.getPalette(k));
    if (score(image.data, mapped.data) <= target) {high = k;} else {low = k + 1;}
  }
  return low;   // the cap when no smaller size scores well enough
}
```

If even `most` colours miss the target it returns `most`; score that size once if you need to know. It assumes the score falls as `k` grows. Mean ΔE2000 does: on four photos it rose by at most 0.002 from one size to the next, and the search found the smallest size every time. A score that jumps around can mislead it. With a ΔE2000 score written in JavaScript it took 0.6 to 1.2 s per photo, against 70 to 170 ms to cluster.

## GIFs and palette PNGs

`quantizeToIndices` returns a palette and one index per pixel, which is what these formats store. With `transparent`, pixels below an alpha cutoff share one transparent entry, which counts in `k`; a colour is kept besides it whenever the image has visible pixels, so `k = 1` can give 2 entries (an image with no visible pixels gives just the transparent entry).

**A GIF** with [gifenc](https://github.com/mattdesl/gifenc), keeping a transparent background:

```js
import * as gifenc from 'gifenc';
// Bundlers read gifenc's ES module, which has the named export; plain Node reads its CommonJS build, which has it on the default.
const GIFEncoder = gifenc.GIFEncoder ?? gifenc.default.GIFEncoder;
import { quantizeToIndices } from 'agglomerative-clustering';

// k counts the transparent entry, so 256 is the most a GIF holds. `image` is { data, format: 'rgba', width, height }.
const { entries, indices, indexBits, transparentIndex } = await quantizeToIndices(image, 256, { transparent: true });
if (indexBits !== 8) {throw new Error('unreachable: 256 entries or fewer have 8-bit indices');}   // tells TypeScript `indices` is a Uint8Array
// gifenc and fast-png take a palette as [r, g, b] entries; the library's is flat bytes, transparent entry included.
const toEntries = (flat) => Array.from({ length: flat.length / 3 }, (_, i) => [flat[3 * i], flat[3 * i + 1], flat[3 * i + 2]]);
const colors = toEntries(entries);

const gif = GIFEncoder();
gif.writeFrame(indices, image.width, image.height, { palette: colors, transparent: transparentIndex !== null, transparentIndex: transparentIndex ?? 0 });
gif.finish();
const bytes = gif.bytes();
```

**A palette PNG** with [fast-png](https://github.com/image-js/fast-png): the same call, then `forPng`, which puts the transparent entry first and gives it alpha 0. A PNG lists alpha for the first palette entries only, in order, and fast-png writes just the alphas below 255, so with the transparent entry anywhere else the alpha lands on the wrong colour. `forPng` swaps entry 0 and the transparent entry in the palette and in the indices together (the two have to change together), adds alpha to every entry, and does nothing to the transparency when there is none, so it serves an opaque image too:

```js
import { encode } from 'fast-png';

// `toEntries` is from the GIF recipe above. The result is the `data` and `palette` that fast-png takes.
function forPng({ entries, indices, transparentIndex }) {
  const t = transparentIndex ?? 0;
  const swap = (i) => (i === t ? 0 : i === 0 ? t : i);
  const colors = toEntries(entries);
  return {
    data: indices.map(swap),
    palette: colors.map((_, i) => [...colors[swap(i)], i === 0 && transparentIndex !== null ? 0 : 255]),
  };
}

const png = encode({ width: image.width, height: image.height, depth: 8, channels: 1, ...forPng({ entries, indices, transparentIndex }) });
```

Leave out `transparent` from the `quantizeToIndices` call for an opaque image, and `forPng` returns the indices and palette unchanged (with alpha 255). Don't pass `indices` and `entries` to the encoder yourself for an image with a transparent entry, and don't swap only one of them.

`transparent` is on or off for each pixel, so a palette PNG can't hold soft edges or shadows: pixels with alpha below the cutoff become the transparent entry and the rest are drawn opaque. For those, write an RGBA PNG with the palette's colours and each pixel's own alpha, which is the [straight-output recipe](#straight-pixels-from-a-premultiplied-source) (it works for a straight source too, with `premultiplied` left off).

## Animated GIFs and sets of images

One palette for a whole animation (or a set of images that should share colours) keeps colours from flickering between frames. Cluster a sample of the frames as one image, by putting their pixels end to end, then map every frame with that clustering:

```js
import { buildClustering, quantizeToIndices } from 'agglomerative-clustering';

// `frames` are { data, format: 'rgba', width, height }. Every 5th one, end to end, is one image to cluster.
const sample = frames.filter((_, i) => i % 5 === 0);
const pixels = new Uint8Array(sample.reduce((n, frame) => n + frame.data.length, 0));
let offset = 0;
for (const frame of sample) {pixels.set(frame.data, offset); offset += frame.data.length;}
const clustering = await buildClustering({ data: pixels, format: 'rgba' }, { precision: 6, transparent: true });
const shared = await clustering.getPalette(255);   // 255 colours, and room for the transparent entry

for (const frame of frames) {
  // The same colours at the same indices in every frame, and the transparent entry (when a frame has transparent pixels)
  // right after them: index 255, or fewer when the sample has fewer than 255 colours. Ordered dithering is a fixed pattern, so the parts of the picture that don't move stay the same from
  // frame to frame; error diffusion would make them shimmer.
  const { entries, indices, transparentIndex } = await quantizeToIndices(frame, shared, { transparent: true, dither: 'ordered' });
  gif.writeFrame(indices, width, height, { palette: toEntries(entries), transparent: transparentIndex !== null, transparentIndex: transparentIndex ?? 0 })
}
```

- **Cut once, map with the palette.** A palette passed to `quantizeToIndices` has the transparent entry added after it, so 255 colours make at most 256 entries. Cutting per frame instead (each frame's own 256-entry cut) gives a frame without transparent pixels 256 colours, a finer cut with one colour split in two, so still parts of the picture would change colour between frames.
- **A frame with no transparent pixels has no transparent entry**, so its palette is one entry shorter; a GIF with one global palette can use the longer one throughout. Take the transparent entry's index from `transparentIndex` (it is `shared.length / 3`: 255 when the sample has that many colours, fewer for an animation of few colours, such as pixel art).
- **Every frame of a GIF has its size.** The example writes all frames at `width` × `height`; for a set of photos of different shapes, resize them to one size first (sharp: `resize(width, height, { fit: 'contain', background })` letterboxes). Clustering the sample doesn't need this: the frames are joined as pixels, without a width.
- **In parallel:** with the worker entry, a few `createWorker()`s map frames side by side. On small frames (320×240) the cost of sending them across outweighs the gain.

### Faster ordered dithering: map frames in batches

Ordered dithering builds a recipe (a mix of palette colours) for every distinct colour in the image, on every call, and the frames of a clip share most of their colours, so mapping them one call each builds the same recipes again and again. Map several frames in one call instead: stack them into one tall image and slice the indices back. The indices are the same as the loop above gives, frame for frame:

```js
// Maps `frames` (all the same size, { data, format: 'rgba', width, height }) with `palette`, `batch` frames per call.
// Returns { entries, indices, transparentIndex } for each frame. A batch's indices share one buffer: .slice() one
// before transferring it.
async function mapFramesInBatches(frames, palette, batch = 12) {
  const { width, height } = frames[0];
  const rows = Math.ceil(height / 8) * 8;   // each frame starts on the 8×8 pattern's grid
  const rowBytes = width * 4;
  const results = [];
  for (let start = 0; start < frames.length; start += batch) {
    const group = frames.slice(start, start + batch);
    const data = new Uint8Array(group.length * rows * rowBytes);
    group.forEach((frame, i) => {
      data.set(frame.data, i * rows * rowBytes);
      // Pad by repeating the last row: it adds no colours or transparency the frame didn't have.
      const last = frame.data.subarray((height - 1) * rowBytes, height * rowBytes);
      for (let y = height; y < rows; y++) {data.set(last, (i * rows + y) * rowBytes);}
    });
    const { entries, indices, transparentIndex } = await quantizeToIndices(
      { data, format: 'rgba', width, height: group.length * rows }, palette, { transparent: true, dither: 'ordered' });
    group.forEach((_, i) => {
      results.push({ entries, indices: indices.subarray(i * rows * width, (i * rows + height) * width), transparentIndex });
    });
  }
  return results;
}
```

<!-- Measured by bench/spikes/recipe-reuse/batch-recipe.mjs; results in bench/spikes/recipe-reuse/results-batch-recipe.txt. -->
- **How much faster:** on 36-frame clips (480×270 and 160×90; 255 colours, 16 colours, black and white), batches of 12 took 0.36 to 0.78 of the time of one call per frame on film, and 0.12 to 0.29 on clips whose pixels repeat exactly, such as screen recordings and pans. Larger batches are faster still (the whole clip in one call: 0.27 to 0.69 and 0.06 to 0.24).
- **Why it gives the same indices:** with ordered dithering a pixel's result depends only on its own colour and its position in the 8×8 pattern, counted from the image's top-left pixel, a property that holds through 3.x ([Choosing a dither method](api.md#choosing-a-dither-method)). Padding each frame to a multiple of 8 rows keeps every frame on the same grid; without it, every frame after the first would get a shifted pattern, still valid but no longer the same from frame to frame. Only ordered dithering works this way: error diffusion would carry error from one frame into the next.
- **Other settings:** change the options in the call (`dither: { method: 'ordered', steps: 8 }`, a `transparent` cutoff), keeping the method ordered; to match in OKLab, pass an OKLab `Palette` (`new Palette(bytes, 'oklab')`, or a cut of an OKLab clustering).
- **The transparent entry comes per batch:** when any frame in a batch has transparent pixels, every frame in it gets the transparent entry, so `palette` and `transparentIndex` are the batch's. A GIF with one global palette uses the longer palette anyway.
- **Memory:** a batch is copied once here and once more into the library, so 12 frames at 960×540 take about 50 MB. Keep batches to a few dozen frames: the library reloads its WebAssembly module after a call that leaves it above 256 MB.
- **With workers,** give each worker whole batches: frames mapped in different calls build their recipes again.

## Live video and camera frames

For a palette that follows a video or a camera (ambient light, a live theme), take each frame small and **skip frames while the worker is busy**:

```js
import { createWorker } from 'agglomerative-clustering/worker';

const worker = createWorker({ transfer: true });   // each frame's pixels are fresh, so move them rather than copy
const canvas = new OffscreenCanvas(160, 90);         // a small copy is plenty for a palette
const ctx = canvas.getContext('2d', { willReadFrequently: true });
let busy = false;

const onFrame = () => {
  if (!busy) {
    busy = true;
    ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
    worker.buildPalette(ctx.getImageData(0, 0, canvas.width, canvas.height), 6, { precision: 6 })
      .then(show, console.error)
      .finally(() => {busy = false;});
  }
  video.requestVideoFrameCallback(onFrame);
};
video.requestVideoFrameCallback(onFrame);
```

- **Don't abort the running call when a new frame arrives**, as the slider in [Workers](#workers) does. A slider stops; frames keep coming, so when each palette takes longer than a frame, every call is aborted before it finishes and no palette ever arrives. Skip frames instead, or keep only the newest one waiting.
- **Size.** In a worker with `precision: 6` a palette took about 20 ms at 160×90, 50 ms at 320×180, 100 ms at 640×360 and 185 ms at 1280×720 (on a busy machine, so a ceiling); exact precision is 3 to 7 times slower. 160×90 keeps up with 30 frames a second.
- **Flicker.** Each frame is clustered on its own, so even a still scene with a little noise gives palettes whose colours shift, swap places or split differently from frame to frame. Follow the previous palette and smooth it; in testing this cut the flicker about fourfold, for a lag of two or three frames:

  ```js
  // Match each colour of the previous (smoothed) palette to its nearest new colour, then move a quarter of the way there.
  const follow = (previous, next, weight = 0.25) => {
    if (!previous || previous.length !== next.length) {return Array.from(next);}
    const free = new Set(Array.from({ length: next.length / 3 }, (_, i) => i));
    const smoothed = [];
    for (let i = 0; i < previous.length; i += 3) {
      let best = 0, bestDistance = Infinity;
      for (const j of free) {
        const d = (previous[i] - next[3 * j]) ** 2 + (previous[i + 1] - next[3 * j + 1]) ** 2 + (previous[i + 2] - next[3 * j + 2]) ** 2;
        if (d < bestDistance) {bestDistance = d; best = j;}
      }
      free.delete(best);
      for (let c = 0; c < 3; c++) {smoothed.push(previous[i + c] + weight * (next[3 * best + c] - previous[i + c]));}
    }
    return smoothed;   // fractional values: round them for display
  };
  ```
- **One palette for a whole clip** (no flicker at all) is the [animated GIF](#animated-gifs-and-sets-of-images) recipe: cluster a sample of frames once.
- **In Node**, pipe ffmpeg's raw output and hand each frame to a few `createWorker()`s; memory stayed flat over thousands of frames in testing. Ask for `-f rawvideo -pix_fmt bgra` and pass `format: 'bgra'`, or `-pix_fmt bgr0` with `format: 'bgrx'` for video without alpha (ffmpeg fills that byte with 255 for opaque sources but passes alpha through from sources that have it, so `'bgrx'` is the safe name). Frames arrive in pipe chunks of any size, so collect exactly `width × height × 4` bytes per frame:

  ```js
  import { spawn } from 'node:child_process';
  const ffmpeg = spawn('ffmpeg', ['-i', input, '-vf', 'scale=160:90', '-f', 'rawvideo', '-pix_fmt', 'bgr0', '-']);
  const size = 160 * 90 * 4;
  let pending = Buffer.alloc(0);
  for await (const chunk of ffmpeg.stdout) {
    pending = Buffer.concat([pending, chunk]);
    while (pending.length >= size) {
      const frame = { data: pending.subarray(0, size), format: 'bgrx', width: 160, height: 90 };
      pending = pending.subarray(size);
      onPalette(await worker.buildPalette(frame, 8, { precision: 6 }));
    }
  }
  ```
- **WebCodecs frames** copy straight into a format the library reads, cheaper than drawing to a canvas: `frame.copyTo(buffer, { format: 'BGRA' })` gives BGRA whatever the frame holds (decoders give I420), sized by `frame.allocationSize({ format: 'BGRA' })`. Pass `{ data: buffer, format: 'bgra', width: frame.visibleRect.width, height: frame.visibleRect.height }`, which is what `copyTo` copies (`displayWidth` differs for video with non-square pixels), and call `frame.close()` once copied. Ask for `'BGRA'`, not `'BGRX'`: in a `'BGRX'` copy the fourth byte isn't reliably 255 (frames made from a canvas carry their alpha into it), and if you do get `'BGRX'` frames pass them as `'bgrx'`. Frames made from a canvas copy out premultiplied, so pass `premultiplied: true`; decoded video is opaque, so it is the same either way.

## Workers

Clustering a photo takes about 70 ms, too long to run on a page's main thread while someone drags a slider. The worker entry has the same functions, run in a Web Worker (or a worker thread in Node). A `Clustering`'s methods (`clustering.getPalette(k)`) are the exception: they run on the thread that calls them, so with this entry, re-cut through a handle (below) or the function forms. Handles are deprecated since 4.5.0 and stay the way to re-cut in a worker until 5.0, whose clustering cuts on any thread ([Preparing for 5.0](migrating.md#preparing-for-50)).

```js
import { quantize } from 'agglomerative-clustering/worker';   // same API, one shared worker
const reduced = await quantize(imageData, 16);
```

For live re-cutting, `createWorker().cluster(image)` keeps the image and its clustering in the worker, so each new palette size sends only `k` across:

```js
import { createWorker } from 'agglomerative-clustering/worker';

const worker = createWorker();
const handle = await worker.cluster(imageData, { precision: 6 });

let controller = null;
slider.oninput = async () => {
  controller?.abort();                  // a size the slider has already moved past isn't worth finishing
  const mine = (controller = new AbortController());
  try {
    ctx.putImageData(await handle.quantize(Number(slider.value), { dither: true, signal: mine.signal }), 0, 0);
  } catch (error) {
    if (!mine.signal.aborted) {throw error;}   // an abort is expected; anything else is a real failure
  }
};
```

`signal` and `onProgress` work on every call that takes an image, `worker.cluster(image, options)` included. An aborted call rejects with the signal's reason (an `AbortError` `DOMException`, unless you give `abort()` a reason of your own).

Calls to one worker run in order, and re-mapping a large image takes a while (0.2 to 0.3 s at 12 megapixels, about 1 s dithered), so without the `signal` a fast drag queues up every size it passed through and the picture keeps changing after the slider stops. Re-cutting alone (`handle.getPalette(k)`, `handle.getSwatches(k)`) takes well under a millisecond and needs none of this.

Cancelling stops a call already mapping within a slice, about 10 ms (from 3.7.0) and skips calls still waiting their turn, so the picture stays close behind the slider with every dither method, even ordered dithering with many steps (a second or more; see [Choosing a dither method](api.md#choosing-a-dither-method)).

**A large export, with progress and a Cancel button.** Clustering is the first half of the work, so it takes the signal too, and the handle is released however the export ends: it holds a copy of the image and its clustering in the worker (the pixels alone are 24 MB for a 6-megapixel RGBA image):

```js
const controller = new AbortController();
cancel.onclick = () => controller.abort();
const { signal } = controller;
const handle = await worker.cluster(big, { precision: 6, signal, onProgress: (f) => bar.value = f / 2 });
try {
  const result = await handle.quantize(16, { dither: 'ordered', signal, onProgress: (f) => bar.value = 0.5 + f / 2 });
  // ... save result
} finally {
  await handle.release();   // or create the handle with `await using`, where your target supports it
}
```

Splitting the bar in half is a guess: mapping with ordered dithering usually takes longer than clustering, plain mapping much less.

- **Bundlers.** The worker is started with `new Worker(new URL('./worker-thread.mjs', import.meta.url))`, which Vite, webpack 5, Rsbuild and Next.js pick up. Angular, plain esbuild and Rollup need the script copied for them: see [Angular, esbuild, Rollup and other bundlers](environments.md#angular-esbuild-rollup-and-other-bundlers).
- **How many workers.** Each call runs on one thread, so more workers than the machine has cores add memory, not speed: every worker has its own WebAssembly instance and, while it works, a copy of its image. `os.availableParallelism()` (Node) and `navigator.hardwareConcurrency` count logical cores, twice the physical ones on many CPUs; start below that and measure. The [Servers](performance.md#servers) section has a pool.
- **Terminate the workers you create.** A worker you make with `createWorker()` keeps its thread until `terminate()` (or `await using worker = createWorker()`). The shared worker behind the exported functions needs nothing.
- **TypeScript:** a handle keeps the image type it was made from, so a variable that holds one is `ClusteringHandle<ImageData> | null`, not a bare `ClusteringHandle`.

The rest is in the [worker entry reference](api.md#worker-entry).

### Cancelling or showing progress while mapping a large image

<!-- Measured by bench/spikes/slicing-mapping/strips.mjs; results in results-strips.txt there. -->
Mapping a large image can take seconds: a 6-megapixel photo (3072×2048) took 0.2 s with 256 colours undithered, 2.6 s with Floyd–Steinberg and 7.5 s with ordered dithering. Pass `signal` and `onProgress` to any function that maps, as to the ones that cluster: the mapping then runs in slices, checking the signal and reporting progress between them, with the same result as one call for every dither method ([Cancelling and progress](api.md#cancelling-and-progress)).

```js
const controller = new AbortController();  // cancel with controller.abort()
const indexed = await quantizeToIndices(image, palette, {
  dither: 'ordered',
  signal: controller.signal,
  onProgress: (fraction) => bar.value = fraction,
});
```

Before 3.7.0 the mapping functions ran in one piece. The recipes for those versions (a worker of its own to cancel, strips of rows for progress) are in the [3.6.0 guides](https://github.com/RohanFredriksson/agglomerative-clustering/blob/v3.6.0/docs/guides.md#cancelling-or-showing-progress-while-mapping-a-large-image); from 3.7.0 the built-in is exact where the strips weren't, and you can delete them.

## Storing clusterings

Cluster an image once, keep the clustering, and cut it on later visits without clustering again. Storage keeps the bytes but drops the type, so give them back their type with `new Clustering(bytes)`, which also checks them:

```js
import { buildClustering, Clustering, isCodedError } from 'agglomerative-clustering';
import { get, set } from 'idb-keyval';   // IndexedDB; any store that keeps a Uint8Array works the same way

// The clustering of `image` with `options`, from storage if a good copy is there.
async function clusteringFor(key, image, options) {
  const stored = await get(key);          // a plain Uint8Array, or undefined
  if (stored) {
    try {
      return new Clustering(stored);      // the type and its methods back, after checking the bytes
    } catch (error) {
      // 'invalid-clustering': damaged or truncated; 'unsupported-version': written by a newer release. Either way, cluster again.
      if (!isCodedError(error) || (error.code !== 'invalid-clustering' && error.code !== 'unsupported-version')) {throw error;}
    }
  }
  const clustering = await buildClustering(image, options);
  await set(key, clustering);             // stores the bytes
  return clustering;
}

const options = { precision: 6 };
const clustering = await clusteringFor(`${imageId}:${JSON.stringify(options)}`, imageData, options);
const palette = await clustering.getPalette(8);
```

- **Key it by the image and the options.** A clustering doesn't record which image it came from, so a stored one stays valid after the image changes; put what it depends on in the key (an id and a version of the image, and the options).
- **Use the bytes as they come back.** A value read from storage is a plain `Uint8Array`: it has no methods until `new Clustering(bytes)`, and in TypeScript a cast (`stored as Clustering`) compiles but leaves it without them. Wrap the bytes in `new Clustering(bytes)` and use its methods (`clustering.getPalette(8)`), or off the thread `worker.load(bytes)`.
- **Text stores** (`localStorage`, JSON): `JSON.stringify(clustering)` gives an object keyed by index, not bytes. Store base64 instead: in Node `Buffer.from(clustering).toString('base64')`, read back with `new Clustering(Buffer.from(text, 'base64'))`, and in browsers that have them, `clustering.toBase64()` and `Uint8Array.fromBase64(text)`.
- **Size:** 0.3 to 1.5 MB for a 768×512 photo, and about a third of that with `precision: 6` (see [Storing a clustering](api.md#palette-and-clustering)).

## Fixed palettes: e-ink, thread, bricks

Hardware, craft and print often have a palette you didn't choose. `quantizeToIndices(image, palette, options?)` maps to it and gives indices in *your* palette's order (what firmware, thread charts and parts lists need):

```js
const eink = [0,0,0, 255,255,255, 0,255,0, 0,0,255, 255,0,0, 255,255,0, 255,128,0];   // black white green blue red yellow orange
const { indices } = await quantizeToIndices({ data, format: 'rgba', width, height }, eink, { dither: true });
// indices[i] is the entry of `eink` for pixel i: pack it to 4 bits per pixel for the panel
```

- **Undithered, every pixel gets its nearest entry** (ties go to the smaller RGB value, and a repeated entry gets its first index). Dithering diffuses the error to the neighbours, and keeps working when the palette can't reach the image's colours: saturated cyan with the seven e-ink inks comes out as an even mix of white, green and blue, not solid blue.
- **Photos come out too light on the panel?** With a few widely spaced inks, dithering mixes sRGB values (gamma-encoded numbers) where the panel mixes light, and photos come out up to 2.6 times too bright. `ditherInLight` in [Dithering to a few inks: mix in light](api.md#dithering-to-a-few-inks-mix-in-light) is a drop-in replacement for the call above that mixes in light: use it with error diffusion (the default) for stills, or `{ dither: 'ordered' }` where a fixed pattern matters (an animated or partly refreshed display). See [Choosing a dither method](api.md#choosing-a-dither-method).
- **Colour space is a choice here too, and the answer differs from clustering.** `'oklab'` keeps skin tones from going olive when mapping *without* dithering. With small palettes of widely spaced inks (e-ink, grey levels), dither in light with the function above and leave `colorSpace` out: without it every method makes photos too light, and OKLab more so in black and white.
- **Choosing N colours from a fixed set** (the 12 threads that best represent a photo out of 400) is `clustering.chooseFrom(palette, k)`: `palette` is the flat RGB chart and `k` the number of entries to choose. It returns `{ indices, palette }`: `indices` are positions in the chart, ascending (not ranked: the order says nothing about use), and `palette` their colours, ready for `quantizeToIndices(image, palette)`. It always gives exactly `k` entries. It is a good choice, not always the best one.
  - **How it chooses.** It cuts the clustering, snaps each cut colour to its nearest entry, and cuts finer until `k` distinct entries appear; after clustering this takes about a millisecond. On the Kodak photos with large charts that start beat "the N most used threads" by about 3 to 4 dB PSNR at 6 to 12 threads; the gain shrinks as N grows. It then swaps entries in and out while a swap brings the mapped image closer to the photo. That can find an entry that serves several of the image's colours at once, which snapping each cut colour can't. On the 24 Kodak photos with a 584-colour chart, mapped in RGB without dithering, the swaps lowered the mean ΔE2000 of the starting choice from 9.25 to 8.52 at 6 threads and from 7.77 to 7.13 at 12 (better on 19 and 21 of the 24 photos, worse on 4 and 3), and raised PSNR by 0.4 to 0.45 dB<!-- bench/spikes/fixed-subset-oklab/measure.mjs → results.txt -->. The swaps work on 1024 swatches, so their time doesn't grow with the image.
  - **Which space to score in.** `chooseFrom` scores in sRGB values by default, like the library's `colorSpace`, whatever space the clustering was made in. Pass `{ colorSpace: 'oklab' }` for a lower mean ΔE2000, which on the page shows as a closer match in large soft areas such as backgrounds and skin; the gain follows the space the search scores in, not the one you map in. But it can grey out small vivid areas: with 12 of 584 threads it lowered the mean ΔE2000 on the Kodak photos from 7.13 to 6.87, yet the most saturated pixels (8.6% of them) came out further off (10.74 against 9.85) and duller, and on the parrots photo at 16 threads the pink cheek patch and a teal feather turned grey (seen by eye in an exploratory test). From 24 threads that cost was gone, and with a few widely spaced colours OKLab was better throughout: with 4 of 26 pigments, a mean ΔE2000 of 18.7 against 23.3<!-- bench/spikes/fixed-subset-oklab/accents.mjs → results-accents.txt; measure.mjs → results.txt -->. So for embroidery and other small vivid details, keep the default and compare both on your images; for a handful of paints or inks, use `{ colorSpace: 'oklab' }`. The snapping step stays in RGB: only the search's space was measured to matter.
  - **In 5.0** it becomes a function, `chooseFrom(clustering, palette, k)`; the method is deprecated since 4.5.0 and has no other 4.x form, so keep using it.
  - **Speed:** each pass of the swaps sweeps the swatches once per entry in the chart: 18 ms for 12 of 584 threads and 34 ms for 40, 26 to 48 ms for 12 to 40 of 1000 (medians on the Kodak photos, 86 ms at worst; with `{ colorSpace: 'oklab' }`, 22 to 49 ms and 30 to 64 ms)<!-- bench/spikes/choose-from/speed.mjs → results-speed.txt: clustering.chooseFrom itself -->. A worker's `handle.chooseFrom(palette, k)` and `loaded.chooseFrom(palette, k)` run it in the worker, so the page doesn't wait for it.
  - **A live count under a slider.** The legend and the shopping list count stitches, which maps the image to the chosen entries: that pass, not `chooseFrom`, is the cost of moving a slider. On kodim23 with 584 threads, at 12 megapixels it took about 0.2 s undithered and 0.8 to 1.0 s dithered (12 and 40 entries), against 16 to 22 ms undithered and 67 to 82 ms dithered at 1 megapixel<!-- bench/spikes/choose-from/count-slider.mjs → results-count.txt -->. When the full-size pass is slow for a slider, count on a downscaled copy for the live legend and run the full-size count once, when the person stops (counts on a downscaled copy differ from the full-size ones, more so dithered, so the legend changes when the full-size count runs). In a worker, `handle.quantizeToIndicesWithPalette(choice.palette, options)` on the handle of `worker.cluster(image)` keeps the image in the worker, so a slider move doesn't send it again.

  ```js
  // Off the page: with 'agglomerative-clustering/worker', `worker.cluster(image)` or `worker.load(clustering)` gives a handle whose chooseFrom runs in the worker.
  import { buildClustering, quantizeToIndices } from 'agglomerative-clustering';

  const clustering = await buildClustering(image);
  const choice = await clustering.chooseFrom(threads, 12);      // { indices, palette }: pass { colorSpace: 'oklab' } to score in OKLab: lower mean error, can grey out small vivid areas
  // choice.indices: positions in `threads`, ascending. For the legend and the shopping list, count the stitches,
  // mapping with the options you will use (dithering changes the counts):
  const legend = await countThreads(image, choice, { dither: true });
  // [{ thread: 213, count: 4120 }, ...]: most used first, without threads no pixel was mapped to

  // Pixels per chosen thread, most used first, leaving out threads no pixel was mapped to (it happens, more often with
  // 'oklab'). `options` are quantizeToIndices's with a palette: dither as you will stitch, and pass `transparent: true` for
  // an image with transparent areas, or they are counted to the nearest thread.
  async function countThreads(image, choice, options) {
    const { indices, transparentIndex } = await quantizeToIndices(image, choice.palette, options);
    const counts = new Array(choice.indices.length).fill(0);
    for (const s of indices) {if (s !== transparentIndex) {counts[s]++;}}
    return choice.indices.map((j, s) => ({ thread: j, count: counts[s] })).filter((e) => e.count > 0).sort((x, y) => y.count - x.count);
  }
  ```
- **Transparent pixels** map to whichever entry is nearest their colour values (often black, as fully transparent pixels are often stored as black, but not always) unless you pass `transparent`, which appends an entry for them (so a 1- or 2-bit panel has no room for it): composite the image onto your background first.
- **Index width:** up to 256 entries give 8-bit indices; more give 16-bit ones (`indexBits` says which), so a 257-colour palette doesn't fit an 8-bit format.
- **Speed:** a palette of more than 1024 colours is mapped about three times slower than one of 1024 or fewer, and dithered about four to six times slower (at 12 megapixels, about 2 s with 1024 colours against 8 to 13 s with 1025 to 2000).

## Batches of images

For placeholders, theming or colour search over a site's images, one call each is fast enough, and most of the time goes to decoding:

- **Downscale first.** 512 px on the long side changes the palette by about 2% (256 px by 6%, 64 px by half) and is 3 to 8 times faster; with `precision: 6` a photo takes about 20 ms.
- **Use a few workers, not one per image.** The main entry runs one call at a time, so throughput comes from several `createWorker()`s (the [pool](performance.md#servers)). About four is the sweet spot; more mostly adds memory.
- **Cache palettes, not clusterings:** 1,500 palettes are about half a megabyte of JSON, and 1,500 clusterings are 0.2 to 1 GB. Key the cache by the image's content hash, the library's version and your options (a bug fix in a minor release can change a palette: see [stability](stability.md)).
- **A dominant colour** is the heaviest swatch of `clustering.getSwatches(5)` ([Heaviest first](#heaviest-first) has the one line, and why to keep `k` fixed). These colours are averages of regions, so they are muted: for vivid accents, a library built for them (node-vibrant, color-thief) suits better.

## Converting the output

Palettes are flat RGB bytes, the compact form; each format an encoder or UI wants is a line or two away. Given a `palette` (and `weights` and `shares` from `clustering.getSwatches(k)`):

```js
// [[r, g, b], …]: what gifenc, fast-png, color-thief and libimagequant use
const colors = Array.from({ length: palette.length / 3 }, (_, i) => [palette[3 * i], palette[3 * i + 1], palette[3 * i + 2]]);

// A CSS colour, a '#rrggbb' string and a 0xRRGGBB number
const css = (i) => `rgb(${palette[3 * i]} ${palette[3 * i + 1]} ${palette[3 * i + 2]})`;
const toHex = (r, g, b) => '#' + [r, g, b].map((v) => v.toString(16).padStart(2, '0')).join('');
const hexString = (i) => toHex(...palette.subarray(3 * i, 3 * i + 3));
const hexNumber = (i) => (palette[3 * i] << 16) | (palette[3 * i + 1] << 8) | palette[3 * i + 2];
```

### Heaviest first

Palettes come in split order, which is what makes them nest, so the biggest colour isn't necessarily first. Sort to rank them. A sorted palette of one size is no longer the start of a larger one.

**Swatches as objects, heaviest first.** The block stands alone: copy it as it is.

```js
import { buildClustering } from 'agglomerative-clustering';

// Swatches as objects, the largest share first: [{ color: [r, g, b], hex: '#rrggbb', share }, …]
function rankSwatches({ palette, shares }) {
  return Array.from(shares, (share, i) => {
    const color = [palette[3 * i], palette[3 * i + 1], palette[3 * i + 2]];
    const hex = '#' + color.map((v) => v.toString(16).padStart(2, '0')).join('');   // padStart: 10 is '0a', not 'a'
    return { color, hex, share };
  }).sort((a, b) => b.share - a.share);   // equal shares keep split order
}

const ranked = rankSwatches(await (await buildClustering(image)).getSwatches(8));
```

In TypeScript:

```ts
import { buildClustering, type Swatches } from 'agglomerative-clustering';

function rankSwatches({ palette, shares }: Swatches) {
  return Array.from(shares, (share, i) => {
    const color = [palette[3 * i], palette[3 * i + 1], palette[3 * i + 2]] as [number, number, number];
    const hex = '#' + color.map((v) => v.toString(16).padStart(2, '0')).join('');
    return { color, hex, share };
  }).sort((a, b) => b.share - a.share);
}

const ranked = rankSwatches(await (await buildClustering(image)).getSwatches(8));
```

The ranked objects are plain arrays, strings and numbers, so `JSON.stringify(ranked)` writes them as you'd expect. A swatches result itself holds typed arrays, which `JSON.stringify` writes as objects keyed `"0"`, `"1"`, …

**A dominant colour** is the first of those: `rankSwatches(await clustering.getSwatches(5))[0]`. It depends on `k` as much as on the image. The heaviest swatch is whichever region the cut hasn't split yet, so asking for 8 colours instead of 5 changed it by more than ΔE 10 on 11 of 24 Kodak photos. <!-- bench/spikes/swatch-helpers/measure.mjs, results.txt --> Pick one `k` and keep it. And for vivid accent colours, rather than the area-weighted averages these are, see [Picking colours from swatches](#picking-colours-from-swatches).

**A ranked palette to map with** must stay a `Palette`. Plain bytes are matched in RGB, so an OKLab palette rebuilt as a bare `Uint8Array` would quietly map in the wrong space. `new Palette(bytes, colorSpace)` keeps it:

```js
import { Palette } from 'agglomerative-clustering';

// rankSwatches is the function above. In TypeScript, write (swatches: Swatches).
const rankPalette = (swatches) => new Palette(rankSwatches(swatches).flatMap((s) => s.color), swatches.palette.colorSpace);
```

**An indexed image, heaviest first.** There are two ways, depending on what "heaviest" should mean:

```js
// By cluster weight, at no extra cost: map to the ranked palette (indices are positions in the palette you give).
// Cluster with `transparent` so the transparent pixels are left out, as quantizeToIndices does. The transparent entry is
// added after the palette when the image has transparent pixels, so cut 255 for a 256-entry GIF (an opaque image then
// gets 255 colours, one fewer than quantizeToIndices(image, 256)).
const clustering = await buildClustering(image, { transparent: true });
const result = await quantizeToIndices(image, rankPalette(await clustering.getSwatches(255)), { transparent: true });

// By pixels mapped, which can differ (most of all with dithering): count each entry's pixels, sort, and renumber.
// The transparent entry, if there is one, stays last, so `transparentIndex` and `colors` keep their meaning.
function rankIndices(result) {
  const { entries, colors, indices } = result;
  const n = colors.length / 3;                                                       // the colour entries
  const used = new Uint32Array(entries.length / 3);
  for (let p = 0; p < indices.length; p++) {used[indices[p]]++;}
  const byUse = Array.from({ length: n }, (_, i) => i).sort((a, b) => used[b] - used[a]);   // old index of the 1st, 2nd, …
  const rank = Uint32Array.from(used.keys());
  const ranked = Uint8Array.from(entries);
  byUse.forEach((old, position) => {
    rank[old] = position;
    ranked.set(entries.subarray(3 * old, 3 * old + 3), 3 * position);
  });
  const rankedIndices = indices.slice();                                             // same typed-array type as `indices`
  for (let p = 0; p < indices.length; p++) {rankedIndices[p] = rank[indices[p]];}
  // The rest of the result (indexBits, transparentIndex, width, height) carries over. `palette` is `entries` under the
  // name 4.x also gives it, so it is replaced too.
  const rankedEntries = new Palette(ranked, entries.colorSpace);
  return { ...result, entries: rankedEntries, palette: rankedEntries, colors: new Palette(ranked.subarray(0, 3 * n), entries.colorSpace),
    indices: rankedIndices };
}
```

The renumbering takes about 40 ms for a 12-megapixel image with 8-bit indices. <!-- bench/spikes/swatch-helpers/indexed.mjs, results-indexed.txt --> For a palette PNG, rank first and then do the swap in [GIFs and palette PNGs](#gifs-and-palette-pngs): `rankIndices` expects the transparent entry last, where the library puts it, and the swap moves it to the front.

### Picking colours from swatches

The library answers which colours an image has and how much of each; choosing among them (a vivid accent, text that contrasts with a background) is colour arithmetic that a colour library already does well. With [culori](https://culorijs.org/):

```js
// Paste below rankSwatches from "Heaviest first", which imports buildClustering.
import { converter, wcagContrast } from 'culori';

const oklch = converter('oklch');
// The ranked swatches with each colour's OKLCh added: l (0-1), c (chroma), h (hue)
const swatches = rankSwatches(await (await buildClustering(image)).getSwatches(12)).map((s) => ({ ...s, ...oklch(s.hex) }));

const background = swatches[0];
// The most colourful swatch that covers at least 2% of the image, as an accent
const accent = swatches.filter((s) => s.share >= 0.02 && s !== background).sort((a, b) => b.c - a.c)[0];
// Text: black or white, whichever contrasts more with the background
const text = wcagContrast(background.hex, '#000') > wcagContrast(background.hex, '#fff') ? '#000' : '#fff';
```

The colours come back as sRGB bytes whatever `colorSpace` they were clustered in; that option only changes how pixels are grouped, so the picks can differ between the two (see [Choosing a colour space](api.md#choosing-a-colour-space)).

### Straight pixels from a premultiplied source

A premultiplied image (`premultiplied: true`) comes back premultiplied, which is right for where it came from (Electron's `createFromBitmap`, Cairo, WIC) and wrong for a destination that wants straight pixels: `new ImageData` and `putImageData`, the JavaScript PNG encoders, sharp's default raw input. For those, map to indices and write each pixel's palette colour with the input's alpha. The result is exactly what `quantize` gives for the same picture as straight pixels (0 pixels differ), and the loop adds under 1% to the call (55 ms on 12 megapixels, against 7.5 s for the mapping). <!-- bench/spikes/premultiplied-straight/recipes.mjs → results.txt --> It runs on the calling thread, even with the worker entry: for a page, run it in a worker of your own or in chunks of rows between awaits.

```js
import { quantizeToIndices } from 'agglomerative-clustering';

// Straight bytes from a premultiplied 'rgba' or 'bgra' image, mapped to k colours, in the input's channel order.
async function toStraight(image, k, options) {
  const { indices, entries: palette } = await quantizeToIndices(image, k, options);   // indexed output is straight
  const { data, format } = image;
  const [red, blue] = format === 'bgra' ? [2, 0] : [0, 2];                  // the palette is RGB
  const out = new Uint8ClampedArray(data.length);                           // same layout as the input
  for (let i = 0, o = 0; i < indices.length; i++, o += 4) {
    const s = indices[i] * 3;
    out[o + red] = palette[s]; out[o + 1] = palette[s + 1]; out[o + blue] = palette[s + 2];
    out[o + 3] = data[o + 3];                                               // alpha comes from the input
  }
  return out;
}

const straight = await toStraight({ data, format: 'rgba', width, height, premultiplied: true }, 16);
ctx.putImageData(new ImageData(straight, width, height), 0, 0);
```

For an RGBA destination (`new ImageData`, a PNG encoder) from either input format, write the palette's RGB in RGBA order, with the input's alpha:

```js
async function toStraightRgba(image, k, options) {
  const { indices, entries: palette } = await quantizeToIndices(image, k, options);
  const out = new Uint8ClampedArray(indices.length * 4);                    // always RGBA
  for (let i = 0, o = 0; i < indices.length; i++, o += 4) {
    const s = indices[i] * 3;
    out[o] = palette[s]; out[o + 1] = palette[s + 1]; out[o + 2] = palette[s + 2];   // the palette is RGB: no swap
    out[o + 3] = image.data[o + 3];                                         // alpha is the fourth byte in both formats
  }
  return out;
}
```

Five things to keep:

- **Take alpha from the input, not the palette.** Palette entries are RGB, so alpha from there makes every pixel opaque.
- **Don't pass `transparent`.** It adds an entry after the palette, which the loop would read as `undefined` and write as 0. A pixel's alpha is already kept pixel for pixel.
- **The output is in the input's channel order.** BGRA in gives BGRA out (the loop swaps the palette's RGB to match, as `quantize` does), so it is not ready for `new ImageData` or a PNG encoder, which want RGBA. For those, use the RGBA variant above.
- **With `createWorker({ transfer: true })`, copy the pixels you send.** The loop reads alpha from `image.data` after the call, and a transferring worker has emptied that array by then (the loop then writes alpha 0 for every pixel: a fully transparent image, with no error). In a version of the function that calls the worker's `quantizeToIndices`, send a copy of the image object, `{ ...image, data: image.data.slice() }`, so the original stays whole (or leave `transfer` off).
- **Don't un-premultiply the mapped output instead.** It reads as "undo what the library did", but the colours were rounded once to premultiply and a second time to undo it: below alpha 16 every pixel is off, by up to 120 per channel, and a 16-colour result has 1,171 colours. <!-- bench/spikes/premultiplied-straight/recipes.mjs → results.txt --> The loop above has none of that.

## Moving from color-thief, node-vibrant, image-q or get-image-colors

This library takes **decoded pixels**, not files, URLs or image elements: decode first ([Decoding image files](#decoding-image-files)), and see [Input](api.md#input) for the formats.

| You used | Use | Notes |
|---|---|---|
| color-thief `getColor(image)` | `rankSwatches(await (await buildClustering(image, { precision: 6 })).getSwatches(5))[0].color` ([Heaviest first](#heaviest-first)) | The heaviest cluster's average colour. |
| color-thief `getPalette(image, n)` | `buildPalette(image, n, { precision: 6 })` | Flat bytes; `[[r, g, b], …]` is one line ([Converting the output](#converting-the-output)). |
| get-image-colors | `rankSwatches(await (await buildClustering(image)).getSwatches(n))` ([Heaviest first](#heaviest-first)) | Objects with `hex` and `share`, most-used first. |
| node-vibrant's named swatches (Vibrant, Muted, …) | `(await buildClustering(image)).getSwatches(16)`, then choose by saturation and lightness yourself ([Picking colours from swatches](#picking-colours-from-swatches)) | There are no named roles: these colours are averages, more muted than node-vibrant's picks. |
| image-q `buildPalette` and `applyPalette` | `quantize(image, k, { dither })`, or `buildPalette` then `quantize(image, palette)` | Same idea, one call; `quantizeToIndices` for indexed output. |

- **Expect different colours.** The palettes are the ones with the least error, not the most vivid or the most frequent, so they won't match what you had (a mean ΔE2000 of 12 to 14 between matched colours, against color-thief, get-image-colors and node-vibrant, in testing).
- **Speed.** color-thief and node-vibrant sample pixels, so they are quick on photos; the exact default here is several times slower at photo sizes. With `precision: 6` it was level with color-thief at 12 megapixels; downscaling helps both. Against image-q it was 4 to 6 times faster.
- **Quality.** Undithered, the error was lower than image-q's Wu (at 16 colours, MSE 71 against 84). `dither: true` diffuses the whole error, so per-pixel error is higher than with image-q's Floyd–Steinberg while the image looks closer from a distance; a strength such as `dither: 0.5` sits between.
