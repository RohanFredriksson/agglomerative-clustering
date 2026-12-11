import { describe, it, expect } from 'vitest';
import { buildClustering, buildPalette, quantize } from '../dist/index.mjs';

// A 2x2 solid red RGBA image.
const solidRed2x2 = new Uint8Array([
    255, 0, 0, 255,
    255, 0, 0, 255,
    255, 0, 0, 255,
    255, 0, 0, 255,
]);
const image = { data: solidRed2x2, format: 'rgba', width: 2, height: 2 };

describe('quantize output mirrors the input', () => {

    it('RawImage (rgba) in → RawImage (rgba) out, with its own keys', async () => {
        const result = await quantize(image, 1);
        expect(result).toEqual({ data: expect.any(Uint8Array), format: 'rgba', width: 2, height: 2 });
        expect(result.data).not.toBe(solidRed2x2);
    });

    it('RawImage preserves format: rgb', async () => {
        const rgbData = new Uint8Array([255, 0, 0, 255, 0, 0, 255, 0, 0, 255, 0, 0]);
        const result = await quantize({ data: rgbData, format: 'rgb', width: 2, height: 2 }, 1);
        expect(result).toHaveProperty('format', 'rgb');
    });

    it('Uint8ClampedArray data in RawImage → Uint8Array in result', async () => {
        const result = await quantize({ ...image, data: new Uint8ClampedArray(solidRed2x2) }, 1);
        expect(result.data).toBeInstanceOf(Uint8Array);
    });

    it('ImageData in → ImageData out', async () => {
        const result = await quantize(new ImageData(new Uint8ClampedArray(solidRed2x2), 2, 2), 1);
        expect(result).toBeInstanceOf(ImageData);
    });

    it('the same with a palette, from buildPalette or a clustering', async () => {
        for (const palette of [await buildPalette(image, 1), (await buildClustering(image)).getPalette(1)]) {
            const result = await quantize(image, palette);
            expect(result).toEqual({ data: expect.any(Uint8Array), format: 'rgba', width: 2, height: 2 });
        }
    });

});
