// `transparent: true` or a cutoff on a format with no alpha is an error, in both entries; `false`, either `alpha` value,
// and a palette from a clustering made with a cutoff never are.
import { describe, it, expect, afterAll } from 'vitest';
import * as ac from '../dist/index.mjs';
import { createWorker } from '../dist/worker.mjs';

const worker = createWorker();
afterAll(() => worker.terminate());

const pixels = 64;
const bytes = (n) => new Uint8Array(pixels * n).map((_, i) => (i * 37 + (i >> 3) * 11) % 256);
const make = (format) => ({ data: bytes(format === 'rgb' ? 3 : 4), format, width: 8, height: 8 });
const noAlpha = ['rgb', 'rgbx', 'bgrx'];
const hint = " If the fourth byte really is alpha, use 'rgba' or 'bgra'.";
const message = (format) => `Invalid transparent: '${format}' has no alpha, so no pixel can be transparent. Leave transparent out (false is accepted).${format === 'rgb' ? '' : hint}`;

const clustering = await ac.buildClustering(make('rgba'), { transparent: true });
const palette = await ac.buildPalette(make('rgb'), 4);

const functions = {
    buildClustering: (m, image, o) => m.buildClustering(image, o),
    buildPalette: (m, image, o) => m.buildPalette(image, 4, o),
    quantize: (m, image, o) => m.quantize(image, 4, o),
    quantizeToIndices: (m, image, o) => m.quantizeToIndices(image, 4, o),
    'quantizeToIndices with a palette': (m, image, o) => m.quantizeToIndices(image, palette, o),
    'quantizeToIndices with a clustering\'s palette': (m, image, o) => m.quantizeToIndices(image, clustering.getPalette(3), o),
};

const entries = { main: ac, worker };

describe.each(Object.keys(entries))('transparent on a format without alpha (%s entry)', (entry) => {
    const m = entries[entry];
    for (const [name, run] of Object.entries(functions)) {
        for (const format of noAlpha) {
            it(`${name} with ${format}: true and a cutoff throw, the rest resolve`, async () => {
                for (const transparent of [true, 128]) {
                    const error = await run(m, make(format), { transparent }).then(() => null, (e) => e);
                    expect(error, String(transparent)).toBeInstanceOf(Error);
                    expect(error.message).toBe(message(format));
                    expect(error.code).toBe('invalid-argument');
                    expect(error.argument).toBe('options.transparent');
                }
                const options = name.startsWith('quantizeToIndices with') ? [{ transparent: false }, undefined] : [{ transparent: false }, { alpha: 'weight' }, { alpha: 'ignore' }, undefined];
                for (const option of options) {
                    await expect(run(m, make(format), option)).resolves.toBeDefined();
                }
            });
        }
        it(`${name} with rgba and bgra and transparent: true resolve`, async () => {
            for (const format of ['rgba', 'bgra']) {
                await expect(run(m, make(format), { transparent: true })).resolves.toBeDefined();
            }
        });
    }

    it('transparent: 0 on rgb keeps the value message', async () => {
        const error = await m.quantize(make('rgb'), 4, { transparent: 0 }).then(() => null, (e) => e);
        expect(error.message).toBe('Invalid transparent: must be a boolean or an integer alpha cutoff from 1 to 255.');
        expect(error.argument).toBe('options.transparent');
    });
});

describe('a stored cutoff is not an option', () => {
    it('a palette from a clustering made with transparent maps an RGB image with no options', async () => {
        await expect(ac.quantizeToIndices(make('rgb'), clustering.getPalette(7))).resolves.toBeDefined();
        await expect(ac.quantize(make('rgb'), clustering.getPalette(8))).resolves.toBeDefined();
    });
    it('shared options { transparent: false, alpha: "ignore" } with rgb', async () => {
        await expect(ac.quantize(make('rgb'), 4, { transparent: false, alpha: 'ignore' })).resolves.toBeDefined();
    });
});
