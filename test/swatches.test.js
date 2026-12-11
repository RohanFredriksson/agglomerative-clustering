import { describe, it, expect } from 'vitest';
import { Clustering, buildClustering, buildPalette, quantizeToIndices } from '../dist/index.mjs';
import { createWorker } from '../dist/worker.mjs';
import { rgba } from './image.js';

// 40 red pixels and two similar blues of 30, plus 20 fully transparent ones.
const px = [];
const add = (rgb, n, alpha = 255) => {for (let i = 0; i < n; i++) {px.push(...rgb, alpha);}};
add([255, 0, 0], 40); add([0, 0, 255], 30); add([20, 20, 235], 30); add([9, 9, 9], 20, 0);
const image = rgba(new Uint8Array(px));

// A 48 x 48 gradient with many distinct colours.
const gradientBytes = new Uint8Array(48 * 48 * 4);
for (let p = 0; p < 48 * 48; p++) {gradientBytes.set([(p % 48) * 5, Math.floor(p / 48) * 5, ((p % 48) * Math.floor(p / 48)) % 256, 255], p * 4);}
const gradient = rgba(gradientBytes, 48);

describe('Clustering.getSwatches', () => {

    it('gives the palette, the pixels each colour covers and each colour\'s share, lined up', async () => {
        const clustering = await buildClustering(image);
        const { palette, weights, shares } = clustering.getSwatches(3);
        expect(palette.toJSON()).toEqual(clustering.getPalette(3).toJSON());
        expect(weights).toBeInstanceOf(Float64Array);
        expect(shares).toBeInstanceOf(Float64Array);
        // Split order: a blue first (30 pixels), then red (40), then the other blue. The transparent pixels count nothing.
        expect(Array.from(weights)).toEqual([30, 40, 30]);
        expect(Array.from(shares)).toEqual([0.3, 0.4, 0.3]);
        expect(shares.reduce((a, b) => a + b, 0)).toBeCloseTo(1, 12);
    });

    it('lines the three arrays up and sums the shares to 1 at every size', async () => {
        const clustering = await buildClustering(gradient);
        for (const k of [1, 2, 3, 10, 100, 5000]) {
            const { palette, weights, shares } = clustering.getSwatches(k);
            expect(weights.length).toBe(palette.size);
            expect(shares.length).toBe(weights.length);
            expect(weights.reduce((a, b) => a + b, 0)).toBe(48 * 48);
            expect(shares.reduce((a, b) => a + b, 0)).toBeCloseTo(1, 9);
            for (let i = 0; i < weights.length; i++) {expect(shares[i]).toBeCloseTo(weights[i] / (48 * 48), 12);}
        }
    });

    it('agrees with how many pixels the colours really cover when nothing is merged', async () => {
        const clustering = await buildClustering(gradient);
        const colors = clustering.maxColors;
        const { weights } = clustering.getSwatches(colors);
        const indexed = await quantizeToIndices(gradient, clustering.getPalette(colors));
        const used = new Float64Array(indexed.palette.size);
        for (const index of indexed.indices) {used[index]++;}
        expect(Array.from(weights)).toEqual(Array.from(used));
    });

    it('gives empty arrays for an image with no visible pixels', async () => {
        const hidden = (await buildClustering(rgba(new Uint8Array(16)))).getSwatches(4);
        expect([hidden.palette.size, hidden.weights.length, hidden.shares.length]).toEqual([0, 0, 0]);
        const none = (await buildClustering(rgba(new Uint8Array(0), 0, 0))).getSwatches(4);
        expect([none.palette.size, none.weights.length, none.shares.length]).toEqual([0, 0, 0]);
    });

    it('throws what the other cuts throw, synchronously', async () => {
        expect(() => new Clustering(new Uint8Array(5))).toThrow(expect.objectContaining({ code: 'invalid-clustering' }));
        const clustering = await buildClustering(image);
        expect(() => clustering.getSwatches(0)).toThrow(expect.objectContaining({ code: 'invalid-argument', argument: 'k' }));
        // A 2.x clustering has no weights.
        const v2 = clustering.bytes;
        v2[1] = 2;
        expect(() => new Clustering(v2).getSwatches(3)).toThrow(expect.objectContaining({ code: expect.stringMatching(/invalid-clustering|unsupported-version/) }));
    });

    it('is what buildPalette gives with the same options, for every kind of image', async () => {
        for (const source of [image, rgba(image.data, 12, 10), { data: new Uint8Array(30).map((_, i) => (i * 29) & 255), format: 'rgb', width: 10, height: 1 }]) {
            for (const options of [{}, { colorSpace: 'oklab', precision: 6 }]) {
                const swatches = (await buildClustering(source, options)).getSwatches(3);
                expect(swatches.palette.toJSON()).toEqual((await buildPalette(source, 3, options)).toJSON());
            }
        }
    });

});

describe('swatches in the worker entry', () => {

    it('cut on this thread from a worker\'s clustering, the same as the main entry\'s', async () => {
        const worker = createWorker();
        try {
            const expected = (await buildClustering(gradient)).getSwatches(12);
            const fromWorker = (await worker.buildClustering(gradient)).getSwatches(12);
            expect(fromWorker.weights).toEqual(expected.weights);
            expect(fromWorker.shares).toEqual(expected.shares);
            expect(fromWorker.palette.toJSON()).toEqual(expected.palette.toJSON());
        } finally {
            await worker.terminate();
        }
    });

});
