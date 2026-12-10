// A value typed as the union `ImageLike` must be accepted by every function that takes an image, and give back the union.
import { quantize, quantizeToIndices, buildPalette } from 'agglomerative-clustering';
import type { ImageLike, ImageFormat, RawImage, Clustering, Palette } from 'agglomerative-clustering';

declare const anything: ImageLike;
declare const raw: RawImage;
declare const bytes: Uint8Array;
declare const imageData: ImageData;
declare const palette: Uint8Array;
declare const clustering: Clustering;

export async function helpers() {
    // A helper a user would naturally write: accepts any supported input.
    const reduced: ImageLike = await quantize(anything, 16, { dither: true });
    const mapped: ImageLike = await quantize(anything, palette);
    const cut: ImageLike = await quantize(anything, clustering.getPalette(4));
    const swatches: Palette = await buildPalette(anything, 8);
    const indexed = await quantizeToIndices(anything, 8);

    // Specific inputs still give specific outputs.
    const b: ImageData = await quantize(imageData, 8);
    const c: RawImage = await quantize(raw, 8);
    const d: RawImage<'rgb'> = await quantize({ data: bytes, format: 'rgb', width: 1, height: 1 }, 8);
    const format: ImageFormat = (await quantize(raw, 8)).format;

    // @ts-expect-error a RawImage in does not give a Uint8Array out
    const wrong: Uint8Array = await quantize(raw, 8);
    // @ts-expect-error nor does an ImageData in give a RawImage out
    const alsoWrong: RawImage = await quantize(imageData, 8);
    void [reduced, mapped, cut, swatches, indexed, b, c, d, format, wrong, alsoWrong];
}
