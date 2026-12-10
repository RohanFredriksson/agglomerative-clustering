import { describe, it, expect } from 'vitest';
import { createRequire } from 'module';
import * as esm from '../dist/index.mjs';

// The CommonJS build requires the ES-module WASM glue, which needs Node's require(esm) (see `engines`).
const require = createRequire(import.meta.url);

describe('CommonJS entry', () => {

    const pixels = new Uint8Array(4 * 64);
    const gradient = { data: pixels, format: 'rgba', width: 8, height: 8 };
    for (let p = 0; p < 64; p++) {pixels.set([p * 4, 255 - p * 4, (p * 37) & 255, 255], p * 4);}

    it('loads with require and exports the same functions', () => {
        const cjs = require('../dist/index.cjs');
        expect(Object.keys(cjs).filter((key) => key !== '__esModule').sort()).toEqual(Object.keys(esm).sort());
    });

    it('gives the same results as the ES module', async () => {
        const cjs = require('../dist/index.cjs');
        const clustering = await cjs.buildClustering(gradient);
        expect(clustering.toJSON()).toEqual((await esm.buildClustering(gradient)).toJSON());
        expect(await cjs.quantize(gradient, 8)).toEqual(await esm.quantize(gradient, 8));
        // the values are one class to both module systems: instanceof and the cuts work across them
        expect(clustering).toBeInstanceOf(esm.Clustering);
        expect(clustering.getPalette(4)).toBeInstanceOf(esm.Palette);
        expect(await cjs.quantize(gradient, await esm.buildPalette(gradient, 4, { colorSpace: 'oklab' }))).toEqual(await esm.quantize(gradient, 4, { colorSpace: 'oklab' }));
    });

    it('can require the worker entry through the exports map', async () => {
        const worker = require('agglomerative-clustering/worker');
        expect(typeof worker.createWorker).toBe('function');
        try {
            expect((await worker.buildPalette(gradient, 4)).toJSON()).toEqual((await esm.buildPalette(gradient, 4)).toJSON());
        } finally {
            await worker.terminate();
        }
    });

});
