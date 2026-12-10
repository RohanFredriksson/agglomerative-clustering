import { describe, it, expect } from 'vitest';
import { buildClustering, buildPalette, quantize } from '../dist/index.mjs';
import { rgba } from './image.js';

// A smooth 64x64 RGBA gradient: many distinct colours, so palettes, binning and dithering all have work to do.
const width = 64, height = 64;
const gradient = new Uint8Array(width * height * 4);
for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
        const o = (y * width + x) * 4;
        gradient[o] = Math.round(x / (width - 1) * 255);
        gradient[o + 1] = Math.round(y / (height - 1) * 255);
        gradient[o + 2] = 96 + ((x * 7 + y * 3) % 64);
        gradient[o + 3] = 255;
    }
}

const colours = (data, channels = 4) => {
    const set = new Set();
    for (let i = 0; i < data.length; i += channels) {set.add((data[i] << 16) | (data[i + 1] << 8) | data[i + 2]);}
    return set;
};

const paletteSet = (palette) => colours(palette.bytes ?? palette, 3);
const image = rgba(gradient, width);

const meanColour = (data) => {
    const sum = [0, 0, 0];
    for (let i = 0; i < data.length; i += 4) {for (let c = 0; c < 3; c++) {sum[c] += data[i + c];}}
    return sum.map((s) => s / (data.length / 4));
};

describe('options validation', () => {

    it('throws on a non-object', async () => {
        await expect(buildClustering(image, 'oklab')).rejects.toThrow('Invalid options');
    });

    it('throws on an unknown option, naming it', async () => {
        await expect(buildClustering(image, { colourSpace: 'oklab' })).rejects.toThrow("Invalid option 'colourSpace'");
    });

    it('throws on an option the function does not take', async () => {
        await expect(buildClustering(image, { dither: true })).rejects.toThrow("Invalid option 'dither'");
        await expect(quantize(image, new Uint8Array([0, 0, 0]), { precision: 6 })).rejects.toThrow('precision applies only where a call clusters');
    });

    it('throws on an unknown colorSpace', async () => {
        await expect(buildClustering(image, { colorSpace: 'lab' })).rejects.toThrow('Invalid colorSpace');
    });

    it('throws on precision out of range or not an integer', async () => {
        for (const precision of [0, 9, 4.5, '6']) {
            await expect(buildClustering(image, { precision })).rejects.toThrow('Invalid precision');
        }
    });

    it('throws on dither out of range', async () => {
        for (const dither of [-0.1, 1.5, 'yes']) {
            await expect(quantize(image, 8, { dither })).rejects.toThrow('Invalid dither');
        }
    });

    it('throws on a width option, which 5.0 removed: the image says its size', async () => {
        await expect(quantize(image, 8, { dither: true, width })).rejects.toThrow("Invalid option 'width'");
    });

});

describe('default options', () => {

    it('match passing no options', async () => {
        const plain = (await buildClustering(image)).toJSON();
        expect((await buildClustering(image, {})).toJSON()).toEqual(plain);
        expect((await buildClustering(image, { colorSpace: 'rgb', precision: 8 })).toJSON()).toEqual(plain);
        expect(await quantize(image, 16, { dither: false })).toEqual(await quantize(image, 16));
    });

});

describe('colorSpace: oklab', () => {

    it('gives a palette of k colours', async () => {
        const palette = await buildPalette(image, 16, { colorSpace: 'oklab' });
        expect(palette.size).toBe(16);
    });

    it('is deterministic', async () => {
        const a = await buildClustering(image, { colorSpace: 'oklab' });
        const b = await buildClustering(image, { colorSpace: 'oklab' });
        expect(a.toJSON()).toEqual(b.toJSON());
    });

    it('differs from rgb clustering', async () => {
        expect((await buildClustering(image, { colorSpace: 'oklab' })).bytes).not.toEqual((await buildClustering(image)).bytes);
    });

    it('quantizes to colours from its own palette', async () => {
        const clustering = await buildClustering(image, { colorSpace: 'oklab' });
        const palette = clustering.getPalette(12);
        const result = await quantize(image, palette);
        for (const colour of colours(result.data)) {expect(paletteSet(palette).has(colour)).toBe(true);}
    });

    it('keeps a single colour exact', async () => {
        const red = new Uint8Array([255, 0, 0, 255, 255, 0, 0, 255]);
        expect(Array.from((await buildPalette(rgba(red), 4, { colorSpace: 'oklab' })).bytes)).toEqual([255, 0, 0]);
    });

});

describe('precision', () => {

    it('bounds the clustering by the number of bins', async () => {
        // 3 bits per channel leaves at most 8^3 = 512 bins, so at most 511 merges.
        const clustering = await buildClustering(image, { precision: 3 });
        const merges = clustering.maxColors - 1;
        expect(merges).toBeLessThan(512);
        expect(merges).toBeLessThan(colours(gradient).size - 1);
    });

    it('still gives a full palette', async () => {
        const palette = await buildPalette(image, 32, { precision: 5 });
        expect(palette.size).toBe(32);
    });

    it('works with quantize', async () => {
        const result = await quantize(image, 16, { precision: 4 });
        expect(result.data.length).toBe(gradient.length);
        expect(colours(result.data).size).toBeLessThanOrEqual(16);
    });

});

describe('dither', () => {

    const palette = new Uint8Array([0, 0, 0, 255, 255, 255, 255, 0, 0, 0, 0, 255]);

    it('only uses palette colours', async () => {
        const result = await quantize(image, palette, { dither: true });
        const allowed = paletteSet(palette);
        for (const colour of colours(result.data)) {expect(allowed.has(colour)).toBe(true);}
    });

    it('keeps the mean colour closer to the original than plain mapping', async () => {
        const original = meanColour(gradient);
        const error = (data) => meanColour(data).reduce((sum, v, c) => sum + (v - original[c]) ** 2, 0);
        const plain = (await quantize(image, palette)).data;
        const dithered = (await quantize(image, palette, { dither: true })).data;
        expect(error(dithered)).toBeLessThan(error(plain));
    });

    it('changes the output, and a strength of 0 does not', async () => {
        const plain = await quantize(image, 8);
        expect(await quantize(image, 8, { dither: 1 })).not.toEqual(plain);
        expect(await quantize(image, 8, { dither: 0 })).toEqual(plain);
    });

    it('preserves alpha and leaves fully transparent pixels undithered', async () => {
        const pixels = new Uint8Array(gradient);
        for (let i = 3; i < pixels.length; i += 4) {pixels[i] = (i >> 2) % 3 === 0 ? 0 : 200;}
        const plain = (await quantize(rgba(pixels, width), palette)).data;
        const result = (await quantize(rgba(pixels, width), palette, { dither: true })).data;
        for (let i = 3; i < pixels.length; i += 4) {
            expect(result[i]).toBe(pixels[i]);
            if (pixels[i] === 0) {expect(Array.from(result.subarray(i - 3, i))).toEqual(Array.from(plain.subarray(i - 3, i)));}
        }
    });

    it('takes the size from a RawImage and passes it through', async () => {
        const result = await quantize({ data: gradient, format: 'rgba', width, height }, 8, { dither: true });
        expect(result.width).toBe(width);
        expect(result.height).toBe(height);
    });

    it('takes the width from ImageData', async () => {
        const image = new ImageData(new Uint8ClampedArray(gradient), width, height);
        const result = await quantize(image, 8, { dither: true });
        expect(result).toBeInstanceOf(ImageData);
        expect(result.width).toBe(width);
        expect(Array.from(result.data)).not.toEqual(Array.from((await quantize(image, 8)).data));
    });

    it('works on rgb data', async () => {
        const rgb = new Uint8Array(width * height * 3);
        for (let p = 0; p < width * height; p++) {for (let c = 0; c < 3; c++) {rgb[p * 3 + c] = gradient[p * 4 + c];}}
        const result = await quantize({ data: rgb, format: 'rgb', width, height }, 8, { dither: true });
        expect(result.data.length).toBe(rgb.length);
    });

});

describe('empty images', () => {

    const empty = rgba(new Uint8Array(0));

    it('give an empty clustering (just the header) and palette', async () => {
        const clustering = await buildClustering(empty);
        expect(clustering.bytes.length).toBe(22);
        expect(clustering.maxColors).toBe(0);
        expect(clustering.getPalette(4).size).toBe(0);
        expect((await buildPalette(empty, 4)).size).toBe(0);
    });

    it('quantize to an empty image, and leave the module usable', async () => {
        expect((await quantize(empty, 4)).data.length).toBe(0);
        expect((await quantize(empty, 4, { dither: true })).data.length).toBe(0);
        expect((await buildPalette(image, 4)).size).toBe(4);
    });

});
