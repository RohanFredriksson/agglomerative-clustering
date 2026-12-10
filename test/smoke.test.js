import { describe, it, expect } from 'vitest';
import { buildClustering, buildPalette, quantize, Clustering, Palette } from '../dist/index.mjs';

// 2x2 solid red RGBA — 1 unique color, each appearing 4 times.
const solidRed2x2 = { format: 'rgba', width: 2, height: 2, data: new Uint8Array([
    255, 0, 0, 255,
    255, 0, 0, 255,
    255, 0, 0, 255,
    255, 0, 0, 255,
]) };

// 2x2 two-color RGBA — each color appears twice.
const twoColor2x2 = { format: 'rgba', width: 2, height: 2, data: new Uint8Array([
    255, 0,   0, 255,   // red
    0,   0, 255, 255,   // blue
    255, 0,   0, 255,   // red
    0,   0, 255, 255,   // blue
]) };

describe('buildClustering', () => {

    it('returns a Clustering with its bytes', async () => {
        const result = await buildClustering(solidRed2x2);
        expect(result).toBeInstanceOf(Clustering);
        expect(result.bytes).toBeInstanceOf(Uint8Array);
        expect(result.maxColors).toBe(1);
    });

    // Clustering format: 22 + 3 + 21 * (uniqueColors - 1) bytes, padded to 7 more than a multiple of 9.
    it('stores 25 bytes for a solid image (1 unique color): 22-byte header + root colour', async () => {
        expect((await buildClustering(solidRed2x2)).bytes.length).toBe(25);
    });

    it('stores 52 bytes for a 2-color image: header + root + one 21-byte merge, padded to 7 more than a multiple of 9', async () => {
        expect((await buildClustering(twoColor2x2)).bytes.length).toBe(52);
    });

});

describe('k larger than the colour count', () => {

    it('means all colours, even beyond the 32-bit range', async () => {
        const all = await buildPalette(twoColor2x2, 2);
        for (const k of [3, 2 ** 31 - 1, 2 ** 31, 2 ** 32, Number.MAX_SAFE_INTEGER]) {
            expect((await buildPalette(twoColor2x2, k)).toJSON()).toEqual(all.toJSON());
        }
        const clustering = await buildClustering(twoColor2x2);
        expect(clustering.getPalette(2 ** 40).size).toBe(all.size);
        expect(await quantize(twoColor2x2, 2 ** 40)).toEqual(await quantize(twoColor2x2, 2));
    });

});

describe('buildPalette', () => {

    it('returns one colour for k = 1', async () => {
        const result = await buildPalette(solidRed2x2, 1);
        expect(result).toBeInstanceOf(Palette);
        expect(result.size).toBe(1);
        expect(result.bytes.length).toBe(3);
    });

    it('returns k colours when the image has enough', async () => {
        expect((await buildPalette(twoColor2x2, 2)).size).toBe(2);
    });

    it('returns the correct color for a solid red image', async () => {
        expect((await buildPalette(solidRed2x2, 1)).bytes).toEqual(new Uint8Array([255, 0, 0]));
    });

});

describe('Clustering.getPalette', () => {

    it('returns one colour for k = 1, synchronously', async () => {
        const clustering = await buildClustering(solidRed2x2);
        const result = clustering.getPalette(1);
        expect(result).toBeInstanceOf(Palette);
        expect(result.size).toBe(1);
    });

    it('returns k colours for a 2-color clustering', async () => {
        expect((await buildClustering(twoColor2x2)).getPalette(2).bytes.length).toBe(6);
    });

});

describe('quantize', () => {

    it('output length equals input length for RGBA, with the image\'s keys', async () => {
        const result = await quantize(solidRed2x2, 1);
        expect(result.data.length).toBe(solidRed2x2.data.length);
        expect(result).toMatchObject({ format: 'rgba', width: 2, height: 2 });
    });

    it('output length equals input length for RGB', async () => {
        const rgbImage = new Uint8Array([255, 0, 0, 255, 0, 0, 255, 0, 0, 255, 0, 0]);
        const result = await quantize({ data: rgbImage, format: 'rgb', width: 2, height: 2 }, 1);
        expect(result.data.length).toBe(rgbImage.length);
    });

    it('quantizing a solid red image to k=1 returns all red pixels', async () => {
        const { data } = await quantize(solidRed2x2, 1);
        for (let i = 0; i < data.length; i += 4) {
            expect([...data.subarray(i, i + 4)]).toEqual([255, 0, 0, 255]);
        }
    });

});
