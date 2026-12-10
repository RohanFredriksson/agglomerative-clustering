// quantize and quantizeToIndices take a palette where k goes (4.4.0): the same call as the deprecated …WithPalette
// functions, on the main entry, on a worker of your own and in the shared worker, with the same errors.
import { describe, it, expect, afterAll } from 'vitest';
import * as ac from '../dist/index.mjs';
import * as workerEntry from '../dist/worker.mjs';

const w = 32, h = 24, photo = new Uint8Array(w * h * 4);
for (let p = 0; p < w * h; p++) {const x = p % w, y = Math.floor(p / w); photo.set([x * 7, y * 9, (x * y) & 255, p % 5 === 0 ? 0 : 255], p * 4);}
const image = { data: photo, format: 'rgba', width: w, height: h };

const worker = workerEntry.createWorker();
afterAll(() => {worker.terminate(); workerEntry.terminate();});

const entries = [['main entry', ac], ['createWorker()', worker], ['shared worker', workerEntry]];

const codeOf = (promise) => promise.then(() => null, (error) => ({ code: error.code, argument: error.argument, message: error.message }));

describe('quantize(image, palette) and quantizeToIndices(image, palette)', () => {

    it.each(entries)('give what the …WithPalette functions give (%s)', async (_, api) => {
        const oklab = await ac.buildPalette(photo, 6, { colorSpace: 'oklab' });
        const palettes = [oklab, new Uint8Array(oklab), new Uint8ClampedArray(oklab), Array.from(oklab)];
        const optionSets = [undefined, { dither: true }, { dither: 'ordered', colorSpace: 'rgb' }, { signal: new AbortController().signal }];
        for (const palette of palettes) {
            for (const options of optionSets) {
                expect(await api.quantize(image, palette, options)).toEqual(await ac.quantizeWithPalette(image, palette, options));
                expect(await api.quantizeToIndices(image, palette, options)).toEqual(await ac.quantizeToIndicesWithPalette(image, palette, options));
            }
        }
        // transparent adds the entry after the palette, as quantizeToIndicesWithPalette does
        const indexed = await api.quantizeToIndices(image, oklab, { transparent: true });
        expect(indexed).toEqual(await ac.quantizeToIndicesWithPalette(image, oklab, { transparent: true }));
        expect(indexed.palette.length).toBe(oklab.length + 3);
        expect(indexed.transparentIndex).toBe(6);
        // a Palette keeps its colour space through the call
        expect(indexed.palette.colorSpace).toBe('oklab');
        // a number still clusters
        expect(await api.quantize(image, 6)).toEqual(await ac.quantize(image, 6));
    });

    it.each(entries)('refuse the clustering options with a palette, naming why (%s)', async (_, api) => {
        const palette = new Uint8Array([0, 0, 0, 255, 255, 255]);
        for (const key of ['precision', 'alpha', 'transparent']) {
            const value = { precision: 6, alpha: 'ignore', transparent: true }[key];
            const error = await codeOf(api.quantize(image, palette, { [key]: value }));
            expect(error).toMatchObject({ code: 'invalid-argument', argument: `options.${key}` });
            expect(error.message).toContain('applies only where a call clusters the image');
        }
        for (const key of ['precision', 'alpha']) {
            const error = await codeOf(api.quantizeToIndices(image, palette, { [key]: key === 'alpha' ? 'ignore' : 6 }));
            expect(error).toMatchObject({ code: 'invalid-argument', argument: `options.${key}` });
        }
    });

    it.each(entries)('reject a clustering, and what is neither a count nor a palette, as the main entry does (%s)', async (_, api) => {
        const clustering = await ac.buildClustering(photo);
        const asPalette = await codeOf(api.quantize(image, clustering));
        expect(asPalette).toMatchObject({ code: 'invalid-argument', argument: 'palette' });
        expect(asPalette.message).toContain('this is a clustering');
        expect(await codeOf(api.quantizeToIndices(image, clustering))).toEqual(await codeOf(ac.quantizeToIndicesWithPalette(image, clustering)));

        for (const value of [{}, '8', null, undefined]) {
            const error = await codeOf(api.quantize(image, value));
            expect(error).toEqual(await codeOf(ac.quantize(image, value)));
            expect(error).toMatchObject({ code: 'invalid-argument', argument: 'k' });
            expect(error.message).toContain('or a palette');
        }
        // a number that isn't a count is about the count alone
        const fraction = await codeOf(api.quantizeToIndices(image, 1.5));
        expect(fraction).toMatchObject({ code: 'invalid-argument', argument: 'k' });
        expect(fraction.message).not.toContain('palette');
        // a damaged palette gets the palette errors
        expect(await codeOf(api.quantize(image, new Uint8Array(4)))).toMatchObject({ code: 'invalid-argument', argument: 'palette' });
        expect(await codeOf(api.quantize(image, [[1, 2, 3]]))).toMatchObject({ code: 'invalid-argument', argument: 'palette' });
    });

    it('take the palette before the call returns, so the caller may change it at once', async () => {
        const palette = new Uint8Array([10, 20, 30, 200, 210, 220]);
        const expected = await ac.quantize(image, palette);
        for (const api of [ac, worker]) {
            const copy = palette.slice();
            const pending = api.quantize(image, copy);
            copy.fill(0);
            expect(await pending).toEqual(expected);
            const indices = palette.slice();
            const pendingIndices = api.quantizeToIndices(image, indices);
            indices.fill(0);
            expect((await pendingIndices).palette).toEqual(palette);
        }
    });

});
