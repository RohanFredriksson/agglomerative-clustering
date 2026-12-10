import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import * as entry from '../dist/index.mjs';
import { recipe } from './reference/fixed-palette-recipe.js';
const { Palette, buildClustering, chooseFrom } = entry;
import { rgba } from './image.js';

// A smooth photo-like image, and 120 pseudo-random threads (as in test/recipes.test.js).
const w = 64, h = 48, photoBytes = new Uint8Array(w * h * 4);
for (let i = 0; i < w * h; i++) {photoBytes.set([(i % w) * 4, Math.floor(i / w) * 5, ((i % w) * 3 + Math.floor(i / w) * 2) & 255, 255], i * 4);}
let seed = 11;
const threads = new Uint8Array(120 * 3).map(() => (seed = (seed * 16807) % 2147483647) % 256);
const photo = rgba(photoBytes, w);
const slice = (bytes, j) => Array.from(bytes.slice(3 * j, 3 * j + 3));
const fail = (promise) => promise.then(() => null, (error) => error);

describe('chooseFrom', () => {

    it('returns exactly k distinct positions, ascending, and their colours', async () => {
        const clustering = await buildClustering(photo);
        for (const k of [4, 8, 12]) {
            const result = await chooseFrom(clustering, threads, k);
            expect(result.indices).toHaveLength(k);
            expect(new Set(result.indices).size).toBe(k);
            for (let s = 1; s < k; s++) {expect(result.indices[s]).toBeGreaterThan(result.indices[s - 1]);}
            expect(Array.from(result.palette.bytes)).toEqual(result.indices.flatMap((j) => slice(threads, j)));
        }
    });

    it('gives the result palette the given palette\'s space, whichever space it scores in', async () => {
        const clustering = await buildClustering(photo);
        for (const colorSpace of ['rgb', 'oklab']) {
            const result = await chooseFrom(clustering, threads, 8, { colorSpace });
            expect(result.palette.colorSpace).toBe('rgb');
            expect(result.palette instanceof Palette).toBe(true);
            expect((await chooseFrom(clustering, new Palette(threads, 'oklab'), 8, { colorSpace })).palette.colorSpace).toBe('oklab');
        }
    });

    it('fills to k on an image with fewer colours than k', async () => {
        const data = new Uint8Array(4 * 30);
        for (let p = 0; p < 30; p++) {data.set([[255, 0, 0], [0, 255, 0], [0, 0, 255]][p % 3], p * 4); data[p * 4 + 3] = 255;}
        const clustering = await buildClustering(rgba(data));
        const result = await chooseFrom(clustering, threads, 5);
        expect(result.indices).toHaveLength(5);
        expect(new Set(result.indices).size).toBe(5);
    });

    it('gives the first k entries for an empty image', async () => {
        const clustering = await buildClustering(rgba(new Uint8Array(4 * 10)));
        const result = await chooseFrom(clustering, threads, 6);
        expect(result.indices).toEqual([0, 1, 2, 3, 4, 5]);
        expect(Array.from(result.palette.bytes)).toEqual(Array.from(threads.slice(0, 18)));
    });

    it('k equal to the entry count returns every entry', async () => {
        const clustering = await buildClustering(photo);
        const result = await chooseFrom(clustering, threads, 120);
        expect(result.indices).toEqual(Array.from({ length: 120 }, (_, j) => j));
    });

    it('repeated entries give distinct positions', async () => {
        const chart = threads.slice(0, 30 * 3);
        chart.set(chart.slice(3 * 3, 3 * 3 + 3), 7 * 3);
        const clustering = await buildClustering(photo);
        for (const k of [10, 29, 30]) {
            const { indices } = await chooseFrom(clustering, chart, k);
            expect(new Set(indices).size).toBe(k);
        }
    });

    it('an oklab-tagged chart scores in rgb by default', async () => {
        const clustering = await buildClustering(photo);
        const plain = await chooseFrom(clustering, threads, 12);
        const tagged = await chooseFrom(clustering, new Palette(threads, 'oklab'), 12);
        expect(tagged.indices).toEqual(plain.indices);
        expect(tagged.palette.bytes).toEqual(plain.palette.bytes);
    });

    it('scores in rgb unless told, whatever the clustering\'s space, and rgb and oklab really differ (against the 3.7.2 recipe)', async () => {
        const { chooseThreads, improveThreads } = recipe(entry);
        const sorted = (list) => [...list].sort((a, b) => a - b);
        let differ = 0;
        for (const clusteringSpace of ['rgb', 'oklab']) {
            const clustering = await buildClustering(photo, { colorSpace: clusteringSpace });
            for (const k of [6, 12, 24]) {
                const start = await chooseThreads(clustering, threads, k);
                const viaRgb = sorted(await improveThreads(clustering, threads, start, 'rgb'));
                const viaOklab = sorted(await improveThreads(clustering, threads, start, 'oklab'));
                const fallback = (await chooseFrom(clustering, threads, k)).indices;
                expect(fallback, `${clusteringSpace} clustering, k=${k}: default`).toEqual(viaRgb);
                expect((await chooseFrom(clustering, threads, k, { colorSpace: 'rgb' })).indices).toEqual(viaRgb);
                expect((await chooseFrom(clustering, threads, k, { colorSpace: 'oklab' })).indices).toEqual(viaOklab);
                if (viaRgb.join() !== viaOklab.join()) {differ++;}
            }
        }
        expect(differ, 'the test only proves something where rgb and oklab choose differently').toBeGreaterThan(0);
    });

    it('the same with and without a signal', async () => {
        const clustering = await buildClustering(photo);
        for (const colorSpace of ['rgb', 'oklab']) {
            const plain = await chooseFrom(clustering, threads, 12, { colorSpace });
            const signalled = await chooseFrom(clustering, threads, 12, { colorSpace, signal: new AbortController().signal });
            expect(signalled.indices).toEqual(plain.indices);
        }
    });

    it('an aborted signal rejects with its reason', async () => {
        const clustering = await buildClustering(photo);
        const reason = new Error('stop');
        const controller = new AbortController();
        controller.abort(reason);
        expect(await fail(chooseFrom(clustering, threads, 12, { signal: controller.signal }))).toBe(reason);
        const later = new AbortController();
        const pending = chooseFrom(clustering, threads, 12, { signal: later.signal });
        later.abort(reason);
        expect(await fail(pending)).toBe(reason);
    });

    describe('errors', () => {
        const cases = [
            ['an empty palette', (c) => chooseFrom(c, new Uint8Array(0), 1), 'palette'],
            ['a palette of 7 bytes', (c) => chooseFrom(c, new Uint8Array(7), 1), 'palette'],
            ['k = 0', (c) => chooseFrom(c, threads, 0), 'k'],
            ['k = 2.5', (c) => chooseFrom(c, threads, 2.5), 'k'],
            ["k = '4'", (c) => chooseFrom(c, threads, '4'), 'k'],
            ['k above the entry count', (c) => chooseFrom(c, threads, 121), 'k'],
            ['a bad colorSpace', (c) => chooseFrom(c, threads, 4, { colorSpace: 'lab' }), 'options.colorSpace'],
            ['onProgress', (c) => chooseFrom(c, threads, 4, { onProgress() {} }), 'options.onProgress'],
            ['dither', (c) => chooseFrom(c, threads, 4, { dither: true }), 'options.dither'],
            ['a clustering as the palette', (c) => chooseFrom(c, c, 4), 'palette'],
            ['stored bytes as the clustering', (c) => chooseFrom(c.bytes, threads, 4), 'clustering'],
            ['a palette as the clustering', () => chooseFrom(new Palette(threads), threads, 4), 'clustering'],
        ];
        for (const [name, call, argument] of cases) {
            it(name, async () => {
                const clustering = await buildClustering(photo);
                const error = await fail(call(clustering));
                expect(error).toMatchObject({ code: 'invalid-argument', argument });
            });
        }
        it('names the entry count in k above it', async () => {
            const clustering = await buildClustering(photo);
            const error = await fail(chooseFrom(clustering, threads, 121));
            expect(error.message).toBe('Invalid k: 121 is more than the 120 entries in the palette; use 120 or fewer.');
        });
    });

    it('never throws synchronously, and needs a 3.x clustering', async () => {
        let promise;
        expect(() => {promise = chooseFrom(undefined, threads, 4);}).not.toThrow();
        expect(await fail(promise)).toMatchObject({ code: 'invalid-argument', argument: 'clustering' });
        const v2 = new entry.Clustering(new Uint8Array(readFileSync(new URL('../fixtures/clusterings/v2.bin', import.meta.url))));
        expect(await fail(chooseFrom(v2, threads, 4))).toMatchObject({ code: 'unsupported-version' });
    });

});
