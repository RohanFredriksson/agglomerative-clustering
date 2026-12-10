// A Node-only project: no DOM lib, so no global `ImageData`. The declarations must compile with `skipLibCheck` off,
// and the types must stay precise (not fall back to `any`).
import { quantize, quantizeToIndices, init, buildClustering } from 'agglomerative-clustering';
import { createWorker, quantize as workerQuantize } from 'agglomerative-clustering/worker';
import type { ImageLike, PlatformImageData, RawImage, Palette } from 'agglomerative-clustering';

declare const raw: RawImage;
declare const bytes: Uint8Array;
declare const buffer: Buffer;
declare const anything: ImageLike;

export async function run() {
    const a: RawImage = await quantize(raw, 16);
    const fromBuffer = { data: buffer, format: 'rgba' as const, width: 4, height: 4 };    // a Node Buffer is a Uint8Array
    const c: RawImage<'rgba'> = await quantize(fromBuffer, 16);
    const d: ImageLike = await quantize(anything, 16);
    const e: RawImage = await workerQuantize(raw, 16);
    const clustering = await createWorker().buildClustering(raw);
    const palette: Palette = clustering.getPalette(4);
    const g: RawImage = await quantize(raw, palette);
    const indexed = await quantizeToIndices(fromBuffer, 8, { transparent: true, signal: new AbortController().signal });
    const info = (await buildClustering(raw)).getClusteringInfo();
    const mse: Float64Array = info.mse;
    await init({ wasm: 'clustering.wasm' });
    await init({ wasm: new Uint8Array(8) });

    // These only prove something if the types did not collapse to `any`:
    // @ts-expect-error a RawImage result is not a string
    const notAString: string = a;
    // @ts-expect-error a bare Uint8Array is not an image
    await quantize(bytes, 16);
    // @ts-expect-error an unknown option
    await quantize(raw, 4, { reserveTransparent: true });
    const h: RawImage = await quantize({ data: bytes, format: 'bgra' as const, width: 4, height: 1 }, 4);
    // Without the DOM lib there is no ImageData: the platform type is never.
    const noPlatform: [PlatformImageData] extends [never] ? true : false = true;
    void [noPlatform];
    void [a, c, d, e, g, h, indexed, mse, notAString];
}
