// `premultiplied` and the image-key check through the worker entry: the same results as the main entry.
import { describe, it, expect, afterAll, afterEach, vi } from 'vitest';
import { Worker } from 'worker_threads';
import * as ac from '../dist/index.mjs';
import { createWorker } from '../dist/worker.mjs';
import { plain } from './image.js';

const width = 48, height = 32;
const make = () => {
    const data = new Uint8Array(width * height * 4);
    for (let y = 0; y < height; y++) {
        for (let x = 0; x < width; x++) {
            const a = y === 0 ? 0 : (x * 5 + y) % 256;
            // Premultiplied bytes: no colour channel above alpha.
            data.set([Math.round(x * 5 * a / 255), Math.round(y * 7 * a / 255), Math.round(((x * y) & 255) * a / 255), a], (y * width + x) * 4);
        }
    }
    return data;
};
const image = () => ({ data: make(), format: 'rgba', width, height, premultiplied: true });

const worker = createWorker();
afterEach(() => {vi.restoreAllMocks();});
afterAll(() => worker.terminate());

describe('worker entry, premultiplied images', () => {

    it('buildPalette matches the main entry', async () => {
        expect((await worker.buildPalette(image(), 16)).toJSON()).toEqual((await ac.buildPalette(image(), 16)).toJSON());
    });

    it('quantize matches the main entry, with and without dithering, and carries premultiplied', async () => {
        for (const options of [{}, { dither: true }, { dither: 'ordered' }]) {
            const got = await worker.quantize(image(), 16, options);
            expect(got).toEqual(await ac.quantize(image(), 16, options));
            expect(got.premultiplied).toBe(true);
        }
    });

    it('quantizeToIndices, and both calls with a palette, match the main entry', async () => {
        expect(plain(await worker.quantizeToIndices(image(), 16))).toEqual(plain(await ac.quantizeToIndices(image(), 16)));
        const palette = await ac.buildPalette(image(), 8);
        expect(await worker.quantize(image(), palette)).toEqual(await ac.quantize(image(), palette));
        expect(plain(await worker.quantizeToIndices(image(), palette))).toEqual(plain(await ac.quantizeToIndices(image(), palette)));
    });

    it('an unknown key rejects without posting', async () => {
        const post = vi.spyOn(Worker.prototype, 'postMessage');
        const bad = { ...image(), premultiply: true };
        const expected = await ac.buildPalette(bad, 4).catch((e) => e);
        const error = await worker.buildPalette(bad, 4).then(() => null, (e) => e);
        expect(error).toBeInstanceOf(Error);
        expect(error.message).toBe(expected.message);
        expect(error.code).toBe(expected.code);
        expect(error.argument).toBe(expected.argument);
        expect(post).not.toHaveBeenCalled();
    });

    it('image-object errors match the main entry, in its order, without posting', async () => {
        const post = vi.spyOn(Worker.prototype, 'postMessage');
        const small = () => new Uint8Array(16 * 4);
        const cases = {
            'bad format and unknown key': { data: small(), format: 'nope', foo: 1 },
            'size mismatch and unknown key': { data: small(), format: 'rgba', width: 3, height: 4, foo: 1 },
            'no size and a misspelt one': { data: small(), format: 'rgba', widht: 4, height: 4 },
            'no size': { data: small(), format: 'rgba' },
            'premultiplied on rgb': { data: new Uint8Array(48), format: 'rgb', width: 4, height: 4, premultiplied: true },
            'premultiplied 1': { data: small(), format: 'rgba', width: 4, height: 4, premultiplied: 1 },
            'premultiplied function': { data: small(), format: 'rgba', width: 4, height: 4, premultiplied: () => {} },
            'premultiplied symbol': { data: small(), format: 'rgba', width: 4, height: 4, premultiplied: Symbol('x') },
        };
        for (const [name, bad] of Object.entries(cases)) {
            const expected = await ac.buildPalette(bad, 4).catch((e) => e);
            expect(expected, name).toBeInstanceOf(Error);
            const error = await worker.buildPalette(bad, 4).then(() => null, (e) => e);
            expect(error, name).toBeInstanceOf(Error);
            expect(error.message, name).toBe(expected.message);
            expect(error.code, name).toBe(expected.code);
            expect(error.argument, name).toBe(expected.argument);
            expect(error.code, name).toBe('invalid-argument');
        }
        expect(post).not.toHaveBeenCalled();
    });

    it('premultiplied: false is carried and appears on the result', async () => {
        const input = { ...image(), premultiplied: false };
        const got = await worker.quantize(input, 16);
        expect(got.premultiplied).toBe(false);
        expect(got).toEqual(await ac.quantize(input, 16));
    });

    it('transfer: true moves a premultiplied image and gives the right result', async () => {
        const moving = createWorker({ transfer: true });
        try {
            const input = image();
            const got = await moving.quantize(input, 16);
            expect(got).toEqual(await ac.quantize(image(), 16));
            expect(input.data.byteLength).toBe(0);
        } finally {
            await moving.terminate();
        }
    });
});
