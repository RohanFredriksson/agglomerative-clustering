// IndexedImage in 5.0: `entries` is the encoder's bytes (a Uint8Array, the transparent entry last), and `palette` the
// colours without it (a Palette, for mapping the next image). Every call that returns indices gives both, on both
// entries, through a worker of your own and the shared worker.
import { describe, it, expect, afterAll } from 'vitest';
import * as ac from '../dist/index.mjs';
import * as workerEntry from '../dist/worker.mjs';

const w = 32, h = 24, photo = new Uint8Array(w * h * 4);
for (let p = 0; p < w * h; p++) {const x = p % w, y = Math.floor(p / w); photo.set([x * 7, y * 9, (x * y) & 255, p % 5 === 0 ? 0 : 255], p * 4);}
const image = { data: photo, format: 'rgba', width: w, height: h };

const worker = workerEntry.createWorker();
afterAll(() => {worker.terminate(); workerEntry.terminate();});

const check = (result, space) => {
    expect(result.entries).toBeInstanceOf(Uint8Array);
    expect(result.palette).toBeInstanceOf(ac.Palette);
    expect(result.palette.colorSpace).toBe(space);
    const colours = result.transparentIndex === null ? result.entries : result.entries.subarray(0, 3 * result.transparentIndex);
    expect(result.palette.bytes).toEqual(colours);
    if (result.transparentIndex !== null) {expect(result.transparentIndex).toBe(result.entries.length / 3 - 1);}
    expect([result.width, result.height]).toEqual([w, h]);
    expect('colors' in result).toBe(false);
};

describe('IndexedImage', () => {

    it.each([['main entry', ac], ['createWorker()', worker], ['shared worker', workerEntry]])('has entries and palette in every call that returns indices (%s)', async (_, api) => {
        const palette = await ac.buildPalette(image, 6, { colorSpace: 'oklab' });
        for (const transparent of [true, false]) {
            check(await api.quantizeToIndices(image, 8, { transparent }), 'rgb');
            check(await api.quantizeToIndices(image, 8, { transparent, colorSpace: 'oklab' }), 'oklab');
            const given = await api.quantizeToIndices(image, palette, { transparent });
            check(given, 'oklab');
            // A palette you give is used as given: its colours are the first entries, in your order.
            expect(given.entries.subarray(0, palette.bytes.length)).toEqual(palette.bytes);
        }
    });

    it('palette maps the next image to the same entries; entries would add the transparent one as a colour', async () => {
        const first = await ac.quantizeToIndices(image, 8, { transparent: true });
        expect(first.transparentIndex).not.toBeNull();
        const next = await ac.quantizeToIndices(image, first.palette, { transparent: true });
        expect(next.entries).toEqual(first.entries);
        expect(next.indices).toEqual(first.indices);
        const wrong = await ac.quantizeToIndices(image, first.entries, { transparent: true });
        expect(wrong.entries.length).toBe(first.entries.length + 3);
    });
});
