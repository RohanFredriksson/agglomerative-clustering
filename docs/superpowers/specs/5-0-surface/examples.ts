import {
  buildClustering, buildPalette, quantize, quantizeToIndices, chooseFrom,
  Clustering, Palette, isCodedError, ditherMethods,
} from 'agglomerative-clustering';
import { createWorker } from 'agglomerative-clustering/worker';
import type { RawImage } from 'agglomerative-clustering';

declare const imageData: ImageData;
declare const pixels: Uint8Array;                   // from a decoder: sharp, pngjs, a camera
declare const frames: ImageData[];
declare const slider: HTMLInputElement;
declare function render(palette: Palette): void;
declare function show(image: ImageData): void;
declare function encodePng(indices: Uint8Array, width: number, height: number, palette: Uint8Array): Uint8Array;
declare function encodeGif(indices: Uint8Array, palette: Uint8Array, transparentIndex: number | null): Uint8Array;
declare const db: { put(key: string, value: unknown): Promise<void>; get(key: string): Promise<any> };
declare const port: MessagePort;

export async function useCases() {
  // 1. A palette from an image
  const palette = await buildPalette(imageData, 8);
  palette.bytes;                                    // Uint8Array [r, g, b, …]
  palette.size;                                     // up to 8

  // 2. Raw bytes say their layout and size (a bare Uint8Array is an error)
  const raw: RawImage<'rgb'> = { data: pixels, format: 'rgb', width: 640, height: 480 };
  await buildPalette(raw, 16, { colorSpace: 'oklab', precision: 6 });

  // 3. Cluster once, cut as often as you like: synchronous, no WebAssembly
  const clustering = await buildClustering(imageData);
  slider.oninput = () => render(clustering.getPalette(+slider.value));

  // 4. Shares for a legend
  const { palette: colours, shares } = clustering.getSwatches(8);

  // 5. Choose a palette size from the error curve
  const { explained } = clustering.getClusteringInfo();
  const k = explained.findIndex((e) => e >= 0.95) + 1;

  // 6. Reduce an image, dithered
  const reduced: ImageData = await quantize(imageData, 16, { dither: 'atkinson' });
  await quantize(imageData, 16, { dither: { method: 'ordered', strength: 0.5, steps: 8 } });

  // 7. Map to a palette you supply; an OKLab palette matches in OKLab without being told
  const brand = [255, 0, 0, 0, 0, 0, 255, 255, 255];
  await quantize(imageData, brand);
  await quantize(imageData, new Palette(brand, 'oklab'));

  // 8. One palette for every frame
  const shared = clustering.getPalette(k);
  for (const frame of frames) {show(await quantize(frame, shared, { dither: 'ordered' }));}

  // 9. A PNG-8: indices, and the entries an encoder writes
  const png = await quantizeToIndices(imageData, 256);
  if (png.indexBits === 8) {encodePng(png.indices, png.width, png.height, png.entries);}

  // 10. A GIF with transparency: k counts the transparent entry
  const gif = await quantizeToIndices(imageData, 256, { transparent: true });
  if (gif.indexBits === 8) {encodeGif(gif.indices, gif.entries, gif.transparentIndex);}

  // 11. The next frame with the same colours: result.palette has no transparent entry,
  //     so it isn't mistaken for black and added twice
  const next = await quantizeToIndices(frames[1]!, gif.palette, { transparent: true });

  // 12. A GIF from a stored clustering: cut 255, pass the cutoff it was made with
  const { transparent } = clustering.getClusteringInfo();
  await quantizeToIndices(imageData, clustering.getPalette(255), { transparent });

  // 13. Store a clustering and read it back
  await db.put('clustering', clustering.bytes);
  const back = new Clustering(await db.get('clustering'));
  // or as JSON, losslessly (base64 bytes): new Clustering(JSON.parse(JSON.stringify(clustering)))

  // 14. Store a palette with its colour space
  localStorage.palette = JSON.stringify(palette);
  const restored = new Palette(JSON.parse(localStorage.palette));

  // 15. Send a palette to another thread; it keeps its colour space
  port.postMessage(palette);
  port.onmessage = (event) => {const received = new Palette(event.data); void received;};

  // 16. The same calls in a worker; the cut stays on this thread, no round trip.
  // Not `await using`: the slider outlives this function, so the worker must too.
  const worker = createWorker();
  const inWorker = await worker.buildClustering(imageData);
  slider.oninput = async () => show(await worker.quantize(imageData, inWorker.getPalette(+slider.value)));

  // 17. Choose 12 threads out of a 400-colour chart
  const chart = new Uint8Array(400 * 3);
  const { indices, palette: threads } = await chooseFrom(clustering, chart, 12);
  const stitches = await quantizeToIndices(imageData, threads, { dither: true });

  // 18. Cancel and watch progress
  const controller = new AbortController();
  await quantize(imageData, 64, { signal: controller.signal, onProgress: (p) => console.log(p) });

  // 19. Errors carry a code and the argument they are about
  try {await quantize(imageData, 0);}
  catch (error) {if (isCodedError(error) && error.argument === 'k') {/* point at the field */}}

  // 20. A choice in a form, from the list of names
  const methods = ditherMethods.map((m) => `<option>${m}</option>`).join('');

  void reduced; void colours; void shares; void next; void back; void restored; void indices; void stitches; void methods;
}

export async function mistakes(clustering: Clustering, palette: Palette, pixels: Uint8Array) {
  // @ts-expect-error a bare Uint8Array has no layout or size
  await buildPalette(pixels, 8);
  // @ts-expect-error width is the image's, not an option
  await quantize(imageData, 8, { dither: true, width: 640 });
  // @ts-expect-error a palette says where it matches: no colorSpace with one
  await quantize(imageData, palette, { colorSpace: 'oklab' });
  // @ts-expect-error nothing is clustered with a palette
  await quantize(imageData, palette, { precision: 6 });
  // @ts-expect-error not in a variable either
  const tuned = { precision: 6 }; await quantize(imageData, palette, tuned);
  // @ts-expect-error premultiplied needs alpha
  await buildPalette({ data: pixels, format: 'rgb', width: 1, height: 1, premultiplied: true }, 4);
  // @ts-expect-error a clustering is not a palette
  await quantize(imageData, clustering);
  // @ts-expect-error buildSwatches is gone: buildClustering, then getSwatches(k)
  await import('agglomerative-clustering').then((m) => m.buildSwatches);
  // @ts-expect-error cuts are synchronous now
  (await clustering.getPalette(8)).then;
}
