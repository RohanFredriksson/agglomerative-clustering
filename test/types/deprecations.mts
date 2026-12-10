// Deprecations (4.5.0): what 5.0 removes is struck through in editors, and nothing that compiled stops compiling. Each line
// marked `// deprecated` must get TypeScript's deprecation report (6385 or 6387) and each marked `// clean` must not;
// test/deprecations.test.js checks the marks through the language service, and `npm run test:types` compiles this file.
import { buildClustering, buildPalette, buildSwatches, quantize, quantizeToIndices, Palette, Clustering } from 'agglomerative-clustering';
import type { RawImage, ImageLike, IndexedImage, MappingIndexOptions, CancelOptions, PaletteLike, MappingOptions } from 'agglomerative-clustering';
import { createWorker, buildClustering as sharedBuildClustering, buildSwatches as sharedBuildSwatches, quantize as sharedQuantize, quantizeToIndices as sharedQuantizeToIndices } from 'agglomerative-clustering/worker';

declare const bytes: Uint8Array;
declare const imageData: ImageData;
declare const unsized: RawImage;
declare const anyImage: ImageLike;
declare const countOrPalette: number | Palette;
const sized: RawImage<'rgba'> & { width: number; height: number } = { data: bytes, format: 'rgba', width: 4, height: 4 };
const palette = new Palette([0, 0, 0, 255, 255, 255]); // clean

export async function calls(clustering: Clustering, result: IndexedImage): Promise<void> {
    await buildClustering(sized); // clean
    await buildClustering(imageData); // clean
    await buildClustering({ data: bytes, format: 'rgb', width: 2, height: 2 }, { colorSpace: 'oklab' }); // clean
    await buildClustering(bytes); // deprecated
    await buildClustering(unsized); // deprecated
    await buildClustering({ data: bytes, format: 'rgba' }); // deprecated
    await buildClustering(anyImage); // deprecated
    await buildPalette(sized, 8, { colorSpace: 'oklab', precision: 6 }); // clean
    await buildPalette(bytes, 8); // deprecated
    await buildSwatches(sized, 8); // deprecated

    await quantize(sized, 8, { colorSpace: 'oklab', dither: true }); // clean
    await quantize(imageData, palette, { dither: 'ordered', signal: new AbortController().signal }); // clean
    await quantize(sized, countOrPalette); // clean
    await quantize(sized, palette, { colorSpace: 'oklab' }); // deprecated
    await quantize(sized, 8, { width: 4 }); // deprecated
    await quantize(bytes, 8); // deprecated
    await quantize(unsized, palette); // deprecated
    await quantizeToIndices(sized, 8, { transparent: true, colorSpace: 'oklab' }); // clean
    await quantizeToIndices(sized, palette, { transparent: true }); // clean
    await quantizeToIndices(sized, palette, { colorSpace: 'rgb' }); // deprecated
    await quantizeToIndices(unsized, 8); // deprecated

    await clustering.getPalette(8); // clean
    await clustering.getSwatches(8); // clean
    await clustering.quantize(sized, 8); // deprecated
    await clustering.quantizeToIndices(sized, 8); // deprecated
    await clustering.chooseFrom(palette, 2); // deprecated
    new Palette([0, 0, 0], 'oklab'); // clean
    new Palette(6); // deprecated
    new Clustering(bytes); // clean
    new Clustering([0xAC, 3]); // deprecated

    void result.entries; // clean
    void result.transparentIndex; // clean
    void result.palette; // deprecated
    void result.colors; // deprecated

    const worker = createWorker(); // clean
    await worker.buildClustering(sized); // clean
    await worker.buildClustering(bytes); // deprecated
    await worker.buildPalette(sized, 4); // clean
    await worker.quantize(sized, palette); // clean
    await worker.quantize(sized, palette, { colorSpace: 'oklab' }); // deprecated
    await worker.quantizeToIndices(sized, 4, { transparent: true }); // clean
    await worker.quantizeToIndices(bytes, 4); // deprecated
    await worker.buildSwatches(sized, 4); // deprecated
    await worker.cluster(sized); // deprecated
    await worker.load(clustering); // deprecated
    await sharedBuildClustering(sized); // clean
    await sharedBuildClustering(bytes); // deprecated
    await sharedBuildSwatches(sized, 4); // deprecated
    await sharedQuantize(sized, 4); // clean
    await sharedQuantize(sized, palette, { colorSpace: 'oklab' }); // deprecated
    await sharedQuantizeToIndices(sized, palette); // clean
}

// What 4.4.0 typed still has the same shape: the last overload is today's signature.
export const asBefore: (image: ImageLike, colors: number | PaletteLike, options?: MappingOptions) => Promise<unknown> = quantize;
export const parameters: Parameters<typeof quantize> = [bytes, palette, { colorSpace: 'oklab', width: 2 }];

export type OldIndexOptions = MappingIndexOptions; // deprecated
export type OldCancelOptions = CancelOptions; // deprecated
