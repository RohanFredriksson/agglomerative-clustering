// Palette and Clustering as values (5.0): fields, copies, saving, cloning, instanceof across copies of the package, the
// constructors' rejections, and the 4.x bridge for tagged palettes.
import { describe, it, expect } from 'vitest';
import { createRequire } from 'node:module';
import { serialize, deserialize } from 'node:v8';
import { inspect } from 'node:util';
import { buildClustering, buildPalette, quantize, quantizeToIndices, chooseFrom, Palette, Clustering, formatVersion } from '../dist/index.mjs';
import * as workerEntry from '../dist/worker.mjs';
import * as legacy from 'agglomerative-clustering-4';

const cjs = createRequire(import.meta.url)('../dist/index.cjs');
const side = 32;
const data = new Uint8Array(side * side * 4).map((_, i) => (i % 4 === 3 ? 255 : (i * 53 + (i >> 7) * 11) & 255));
const image = { data, format: 'rgba', width: side, height: side };
const postAndReceive = (value) => new Promise((resolve) => {
    const { port1, port2 } = new MessageChannel();
    port2.onmessage = (event) => {port1.close(); port2.close(); resolve(event.data);};
    port1.postMessage(value);
});

describe('Palette', () => {
    it('has own, enumerable, read-only fields, and bytes is a copy on each read', () => {
        const palette = new Palette([1, 2, 3, 4, 5, 6], 'oklab');
        expect(Object.keys(palette).sort()).toEqual(['bytes', 'colorSpace', 'size']);
        expect(palette.size).toBe(2);
        expect(palette.colorSpace).toBe('oklab');
        expect(palette.bytes).toEqual(new Uint8Array([1, 2, 3, 4, 5, 6]));
        palette.bytes[0] = 99;
        expect(palette.bytes[0]).toBe(1);
        expect(palette.bytes).not.toBe(palette.bytes);
        expect(() => {'use strict'; palette.colorSpace = 'rgb';}).toThrow(TypeError);
        expect(palette.colorSpace).toBe('oklab');
        expect(palette.length).toBeUndefined();
    });

    it('copies what it is given, and defaults to rgb', () => {
        const bytes = new Uint8Array([10, 20, 30]);
        const palette = new Palette(bytes);
        bytes[0] = 0;
        expect(palette.bytes).toEqual(new Uint8Array([10, 20, 30]));
        expect(palette.colorSpace).toBe('rgb');
        expect(new Palette(new Uint8ClampedArray([1, 2, 3])).bytes).toEqual(new Uint8Array([1, 2, 3]));
        expect(new Palette([]).size).toBe(0);
    });

    it('rejects what is not whole colours of bytes, and an unknown colour space', () => {
        for (const bad of [[300, 0, 0], [1, 2], 'ff0000', 9, null, undefined, {}, [1.5, 0, 0], new Uint16Array(3)]) {
            expect(() => new Palette(bad), String(bad)).toThrow(expect.objectContaining({ code: 'invalid-argument', argument: 'palette' }));
        }
        expect(() => new Palette([0, 0, 0], 'lab')).toThrow(expect.objectContaining({ code: 'invalid-argument', argument: 'colorSpace' }));
        expect(() => new Palette({ bytes: [0, 0, 0], colorSpace: 'lab' })).toThrow(expect.objectContaining({ code: 'invalid-argument' }));
    });

    it('round-trips through toJSON, JSON.stringify, structuredClone, v8.serialize and postMessage', async () => {
        const palette = await buildPalette(image, 6, { colorSpace: 'oklab' });
        expect(palette.toJSON()).toEqual({ bytes: Array.from(palette.bytes), colorSpace: 'oklab' });
        const copies = [
            JSON.parse(JSON.stringify(palette)),
            structuredClone(palette),
            deserialize(serialize(palette)),
            await postAndReceive(palette),
        ];
        for (const copy of copies) {
            expect(copy instanceof Palette).toBe(false);
            const back = new Palette(copy);
            expect(back instanceof Palette).toBe(true);
            expect(back.bytes).toEqual(palette.bytes);
            expect(back.colorSpace).toBe('oklab');
            expect(back.size).toBe(palette.size);
        }
        expect(structuredClone(palette)).toEqual({ bytes: palette.bytes, colorSpace: 'oklab', size: palette.size });
        // Other keys on a saved palette are ignored and worked out again.
        expect(new Palette({ bytes: [1, 2, 3], colorSpace: 'rgb', size: 7 }).size).toBe(1);
        expect(new Palette({ bytes: [1, 2, 3] }).colorSpace).toBe('rgb');
        expect(new Palette(palette, 'rgb').colorSpace).toBe('rgb');
    });

    it('throws a TypeError naming .bytes when iterated', () => {
        const palette = new Palette([1, 2, 3]);
        expect(() => [...palette]).toThrow(/palette\.bytes/);
        expect(() => Array.from(palette)).toThrow(TypeError);
        expect(() => {for (const _ of palette) {void _;}}).toThrow(TypeError);
    });

    it('is shown in Node with its space and colours', () => {
        expect(inspect(new Palette([1, 2, 3], 'oklab'))).toMatch(/^Palette\(oklab, 1 colour\)/);
    });

    it('compares in tests through toJSON or bytes; toEqual on two palettes meets the iterator', () => {
        expect(new Palette([1, 2, 3]).toJSON()).toEqual(new Palette([1, 2, 3]).toJSON());
        expect(new Palette([1, 2, 3]).toJSON()).not.toEqual(new Palette([1, 2, 3], 'oklab').toJSON());
        expect(new Palette([1, 2, 3]).bytes).toEqual(new Uint8Array([1, 2, 3]));
        // Deep equality iterates iterables, so it reaches the iterator's TypeError, which names the way out.
        expect(() => expect(new Palette([1, 2, 3])).toEqual(new Palette([1, 2, 3]))).toThrow(/palette\.bytes/);
    });
});

describe('Clustering', () => {
    it('has own, enumerable, read-only fields, and bytes is a copy on each read', async () => {
        const clustering = await buildClustering(image, { colorSpace: 'oklab' });
        expect(Object.keys(clustering).sort()).toEqual(['bytes', 'colorSpace', 'formatVersion', 'maxColors']);
        expect(clustering.formatVersion).toBe(formatVersion);
        expect(clustering.colorSpace).toBe('oklab');
        expect(clustering.maxColors).toBe(clustering.getClusteringInfo().maxColors);
        const bytes = clustering.bytes;
        bytes[30] ^= 0xFF;
        expect(clustering.bytes).not.toEqual(bytes);
        expect(clustering.getPalette(4).size).toBe(4);
        expect(clustering.length).toBeUndefined();
        expect(() => [...clustering]).toThrow(/clustering\.bytes/);
        expect(inspect(clustering)).toMatch(/^Clustering\(oklab, format 3, /);
    });

    it('cuts synchronously, the palettes carrying its colour space', async () => {
        const clustering = await buildClustering(image, { colorSpace: 'oklab' });
        const palette = clustering.getPalette(5);
        expect(palette instanceof Palette).toBe(true);
        expect(palette.colorSpace).toBe('oklab');
        expect(palette.toJSON()).toEqual((await buildPalette(image, 5, { colorSpace: 'oklab' })).toJSON());
        expect(clustering.getSwatches(5).palette.toJSON()).toEqual(palette.toJSON());
        expect(clustering.getPalette(1e9).size).toBe(clustering.maxColors);
        expect(() => clustering.getPalette(0)).toThrow(expect.objectContaining({ code: 'invalid-argument', argument: 'k' }));
        expect(() => clustering.getPalette(4, {})).toThrow(expect.objectContaining({ code: 'invalid-argument' }));
    });

    it('round-trips through toJSON, JSON.stringify, structuredClone, v8.serialize and postMessage', async () => {
        const clustering = await buildClustering(image);
        const saved = clustering.toJSON();
        expect(saved).toEqual({ formatVersion: 3, colorSpace: 'rgb', maxColors: clustering.maxColors, bytes: expect.any(String) });
        expect(Uint8Array.from(atob(saved.bytes), (c) => c.charCodeAt(0))).toEqual(clustering.bytes);
        const copies = [
            saved,
            JSON.parse(JSON.stringify(clustering)),
            structuredClone(clustering),
            deserialize(serialize(clustering)),
            await postAndReceive(clustering),
            clustering.bytes,
        ];
        for (const copy of copies) {
            const back = new Clustering(copy);
            expect(back instanceof Clustering).toBe(true);
            expect(back.bytes).toEqual(clustering.bytes);
            expect(back.getPalette(7).toJSON()).toEqual(clustering.getPalette(7).toJSON());
        }
        // The fields of a saved clustering are worked out from the bytes, never trusted.
        expect(new Clustering({ ...saved, maxColors: 1, colorSpace: 'oklab' }).maxColors).toBe(clustering.maxColors);
        expect(new Clustering({ ...saved, maxColors: 1, colorSpace: 'oklab' }).colorSpace).toBe('rgb');
        expect(new Clustering(clustering).bytes).toEqual(clustering.bytes);
    });

    it('rejects what is not a clustering, saying what to do', async () => {
        const palette = await buildPalette(image, 4);
        const clustering = await buildClustering(image);
        const cases = [
            [palette, 'invalid-clustering', /palette, not a clustering/],
            [palette.bytes, 'invalid-clustering', /./],
            [clustering.bytes.buffer, 'invalid-clustering', /ArrayBuffer/],
            [{ bytes: 'not base64!' }, 'invalid-clustering', /./],
            [{ bytes: [1, 2, 3] }, 'invalid-clustering', /./],
            [Array.from(clustering.bytes), 'invalid-clustering', /./],
            [null, 'invalid-clustering', /./],
            [42, 'invalid-clustering', /./],
        ];
        for (const [value, code, message] of cases) {
            expect(() => new Clustering(value)).toThrow(expect.objectContaining({ code, argument: 'clustering', message: expect.stringMatching(message) }));
        }
        expect(() => new Clustering(clustering.bytes, 0, 10)).toThrow(expect.objectContaining({ code: 'invalid-clustering' }));
        const newer = clustering.bytes;
        newer[1] = 9;
        expect(() => new Clustering(newer)).toThrow(expect.objectContaining({ code: 'unsupported-version' }));
        const damaged = clustering.bytes;
        damaged[damaged.length - 9] ^= 1;
        expect(() => new Clustering(damaged)).toThrow(expect.objectContaining({ code: 'invalid-clustering' }));
    });
});

describe('copies of the package', () => {
    it('recognise each other\'s values through instanceof, ES module and CommonJS', async () => {
        const esm = await buildClustering(image);
        const fromCjs = await cjs.buildClustering(image);
        expect(fromCjs instanceof Clustering).toBe(true);
        expect(esm instanceof cjs.Clustering).toBe(true);
        expect((await cjs.buildPalette(image, 4)) instanceof Palette).toBe(true);
        expect(cjs.Palette).not.toBe(Palette);
        // And use them: a value from the other copy works through its public fields.
        expect(fromCjs.getPalette(6).toJSON()).toEqual(esm.getPalette(6).toJSON());
        expect((await quantize(image, await cjs.buildPalette(image, 4))).data).toEqual((await quantize(image, 4)).data);
        const chart = [0, 0, 0, 255, 255, 255, 128, 128, 128];
        const [a, b] = [await chooseFrom(fromCjs, chart, 2), await cjs.chooseFrom(esm, chart, 2)];
        expect(a.indices).toEqual(b.indices);
        expect(a.palette.toJSON()).toEqual(b.palette.toJSON());
    });

    it('are the same classes in the worker entry', () => {
        expect(workerEntry.Palette).toBe(Palette);
        expect(workerEntry.Clustering).toBe(Clustering);
    });

    it('do not take a 4.x value as a 5.0 one, but read a 4.x palette with its colour space', async () => {
        const old = await legacy.buildPalette(data, 4, { colorSpace: 'oklab' });
        expect(old instanceof Palette).toBe(false);
        expect((await legacy.buildClustering(data)) instanceof Clustering).toBe(false);
        const bridged = new Palette(old);
        expect(bridged.colorSpace).toBe('oklab');
        expect(bridged.bytes).toEqual(new Uint8Array(old));
        // Passed straight to a call, it matches in its own space too.
        expect((await quantize(image, old)).data).toEqual((await quantize(image, bridged)).data);
        expect((await quantizeToIndices(image, old)).palette.colorSpace).toBe('oklab');
        // A 4.x clustering is bytes, which new Clustering takes as they are.
        const stored = await legacy.buildClustering(data);
        expect(new Clustering(stored).getPalette(5).bytes).toEqual(new Uint8Array(await stored.getPalette(5)));
    });
});
