// Image objects by format, and results narrowed to the input. Uses only types that exist without the DOM lib, so it is
// compiled in every configuration.
import { quantize } from 'agglomerative-clustering';
import { createWorker } from 'agglomerative-clustering/worker';
import type { ImageFormat, ImageLike, ImageResult, RawImage } from 'agglomerative-clustering';

declare const u8: Uint8Array;

export async function premultiplied() {
    // premultiplied: false is accepted on every format; true only with alpha.
    const noAlpha: RawImage = { data: u8, format: 'rgb', width: 1, height: 1, premultiplied: false };
    const withAlpha: RawImage = { data: u8, format: 'rgba', width: 1, height: 1, premultiplied: true };
    const flag: boolean = Math.random() > 0.5;
    // @ts-expect-error premultiplied needs alpha: a boolean that may be true is refused on rgb
    const noAlphaFlag: RawImage = { data: u8, format: 'rgb', width: 1, height: 1, premultiplied: flag };
    const withAlphaFlag: RawImage = { data: u8, format: 'bgra', width: 1, height: 1, premultiplied: flag };
    void [noAlpha, withAlpha, noAlphaFlag, withAlphaFlag];

    // docs/migrating.md: a result variable reused across formats is annotated ImageResult<RawImage>.
    let resultVariable: ImageResult<RawImage> = await quantize({ data: u8, format: 'rgb' as const, width: 4, height: 4 }, 16);
    resultVariable = await quantize({ data: u8, format: 'rgba' as const, width: 4, height: 4 }, 16);
    void resultVariable;

    // The result has the input's own keys, with data a Uint8Array and the literal format kept.
    const r = await quantize({ data: u8, format: 'bgra' as const, width: 4, height: 2 }, 4);
    const rd: Uint8Array = r.data;
    const rf: 'bgra' = r.format;
    const rw: number = r.width;
    const rh: number = r.height;
    void [rd, rf, rw, rh];
    // @ts-expect-error the format is bgra, not rgba
    const wrongFormat: 'rgba' = r.format;
    void wrongFormat;

    const p = await quantize({ data: u8, format: 'rgba' as const, width: 2, height: 2, premultiplied: true as const }, 4);
    const pf: boolean = p.premultiplied;
    void pf;

    // A worker's quantize returns the type of the image given, too.
    const worker = createWorker();
    const img = { data: u8, format: 'bgra' as const, width: 4, height: 1, premultiplied: true as const };
    const hr = await worker.quantize(img, 4);
    const hf: 'bgra' = hr.format;
    const hp: boolean = hr.premultiplied;
    const hd: Uint8Array = hr.data;
    const direct: ImageResult<typeof img> = hr;
    void [hf, hp, hd, direct];
    // @ts-expect-error the image is bgra, not rgba
    const hWrong: 'rgba' = hr.format;
    void hWrong;

    // Generic callers.
    const generic = <I extends ImageLike>(image: I) => quantize(image, 4);
    const byFormat = <F extends ImageFormat>(f: F, data: Uint8Array) => quantize({ data, format: f, width: 1, height: 1 } as RawImage<F>, 4);
    await generic(img);
    await byFormat('rgb', u8);
    await quantize({ data: u8, format: 'rgbx' as const, width: 1, height: 1 }, [0, 0, 0]);

    // RawImage<F> is assignable to RawImage.
    const x: RawImage<ImageFormat> = { data: u8, format: 'rgba', width: 1, height: 1 };
    const y: RawImage = x;
    const z: RawImage = {} as RawImage<'bgrx'>;
    void [y, z];
    // @ts-expect-error an image says its size
    const sizeless: RawImage = { data: u8, format: 'rgba' };
    void sizeless;

    // A union can't be extended, but an alias of one member works.
    // @ts-expect-error an interface can't extend a union type
    interface Extended extends RawImage { extra: number }
    type Rgba = RawImage<'rgba'>;
    const rgba: Rgba = { data: u8, format: 'rgba', width: 1, height: 1 };
    void rgba;

    // One variable can't hold results of different literal inputs: annotate it as RawImage.
    const rgbaImg = { data: u8, format: 'rgba' as const, width: 1, height: 1 };
    const bgraImg = { data: u8, format: 'bgra' as const, width: 1, height: 1 };
    let reused = await quantize(rgbaImg, 4);
    // @ts-expect-error the first result's format is 'rgba'
    reused = await quantize(bgraImg, 4);
    let annotated: RawImage = await quantize(rgbaImg, 4);
    annotated = await quantize(bgraImg, 4);
    void [reused, annotated];
}
