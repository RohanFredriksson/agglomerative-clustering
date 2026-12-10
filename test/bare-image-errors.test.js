// A bare typed array is not an image in 5.0: it says neither its layout nor its size. Every function that takes an image
// rejects it, in both entries, with the same message, before k and the options. Image objects must say their size.
import { describe, it, expect, vi } from 'vitest';
import { buildPalette, buildClustering, quantize, quantizeToIndices, Palette } from '../dist/index.mjs';
import { execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { createWorker } from '../dist/worker.mjs';

const side = 64;
const bareRgba = new Uint8Array(side * side * 4).map((_, i) => (i % 4 === 3 ? 255 : (i * 37) & 255));
const bareRgb = new Uint8Array(side * side * 3).map((_, i) => (i * 37) & 255);
const sized = { data: bareRgba, format: 'rgba', width: side, height: side };

const bare = (kind, bytes, extra = '') => ({
    code: 'invalid-argument', argument: 'image',
    message: `Invalid image: received a bare ${kind} (${bytes} bytes), which says neither its layout nor its size. Pass { data, format: 'rgba', width, height }, or an ImageData.${extra}`,
});
const rgbaError = bare('Uint8Array', '16,384');
const notFour = " Its length isn't a multiple of 4, so it isn't RGBA: for RGB (3 bytes a pixel) use format: 'rgb'; grey has to be expanded to RGBA first.";
const sizeless = { code: 'invalid-argument', argument: 'image', message: expect.stringMatching(/^Invalid image: it has no (width and height|width|height)\. An image object says its size/) };

describe('main entry', () => {
    it('rejects a bare Uint8Array from every function that takes an image, with the exact text', async () => {
        const palette = await buildPalette(sized, 4);
        const runs = [
            () => buildClustering(bareRgba),
            () => buildPalette(bareRgba, 4),
            () => quantize(bareRgba, 4),
            () => quantize(bareRgba, palette),
            () => quantizeToIndices(bareRgba, 4),
            () => quantizeToIndices(bareRgba, palette),
        ];
        for (const run of runs) {await expect(run()).rejects.toMatchObject(rgbaError);}
    });

    it('adds a hint for a length that is not RGBA, a Uint8ClampedArray, and other typed arrays', async () => {
        await expect(buildPalette(bareRgb.subarray(0, 3 * 4095), 4)).rejects.toMatchObject(bare('Uint8Array', '12,285', notFour));
        await expect(buildPalette(new Uint8ClampedArray(bareRgba), 4)).rejects.toMatchObject(bare('Uint8ClampedArray', '16,384', ' For imageData.data, pass the ImageData itself.'));
        await expect(buildPalette(new Uint16Array(64), 4)).rejects.toMatchObject({ code: 'invalid-argument', argument: 'image', message: expect.stringContaining('received a bare Uint16Array') });
    });

    it('requires width and height on an image object, accounting for its data', async () => {
        await expect(buildPalette({ data: bareRgba, format: 'rgba' }, 4)).rejects.toMatchObject(sizeless);
        await expect(buildPalette({ data: bareRgba, format: 'rgba', width: side }, 4)).rejects.toMatchObject(sizeless);
        await expect(buildPalette({ data: bareRgba, format: 'rgba', width: side, height: side + 1 }, 4)).rejects.toMatchObject({ code: 'invalid-argument', argument: 'image' });
        await expect(buildPalette({ data: bareRgba, format: 'rgba', width: 1.5, height: side }, 4)).rejects.toMatchObject({ code: 'invalid-argument', argument: 'image' });
    });

    it('reports the image before k and the options', async () => {
        await expect(buildPalette(bareRgba, 0)).rejects.toMatchObject({ argument: 'image' });
        await expect(buildPalette(bareRgba, 8, { bogus: 1 })).rejects.toMatchObject({ argument: 'image' });
        await expect(buildPalette({ data: bareRgba, format: 'rgba' }, 8, { bogus: 1 })).rejects.toMatchObject({ argument: 'image' });
    });

    it('reports an encoded file with its own error', async () => {
        const png = new Uint8Array(bareRgba.length + 8);
        png.set([0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A]);
        await expect(buildPalette(png, 8)).rejects.toMatchObject({ argument: 'image', message: expect.stringContaining('encoded PNG file') });
    });

    it('accepts the same bytes when they say what they are, and ImageData; a palette is not an image', async () => {
        expect((await buildPalette(sized, 8)).size).toBeGreaterThan(0);
        expect((await buildPalette({ data: bareRgb, format: 'rgb', width: side, height: side }, 8)).size).toBeGreaterThan(0);
        expect((await buildPalette(new ImageData(new Uint8ClampedArray(bareRgba), side, side), 8)).size).toBeGreaterThan(0);
        await expect(buildPalette(new Palette(bareRgb.subarray(0, 768)), 8)).rejects.toMatchObject({ code: 'invalid-argument', argument: 'image' });
    });
});

describe('CommonJS build and first call', () => {
    it('rejects a bare array with the same error as the ES build', async () => {
        const cjs = createRequire(import.meta.url)('../dist/index.cjs');
        await expect(cjs.buildPalette(bareRgba, 8)).rejects.toMatchObject(rgbaError);
    });

    it('rejects as the very first call of a freshly loaded module', () => {
        const url = new URL('../dist/index.mjs', import.meta.url).href;
        const source = `
import { buildPalette } from ${JSON.stringify(url)};
try {await buildPalette(new Uint8Array(16384), 8); console.log(JSON.stringify(null));} catch (e) {console.log(JSON.stringify({code: e.code, argument: e.argument, message: e.message}));}
`;
        const out = JSON.parse(execFileSync(process.execPath, ['--input-type=module', '-e', source], { encoding: 'utf8' }).trim().split('\n').pop());
        expect(out).toEqual({ code: rgbaError.code, argument: rgbaError.argument, message: rgbaError.message });
    });
});

describe('worker entry', () => {
    it('rejects with the same message, code and argument, and posts nothing', async () => {
        const worker = createWorker();
        try {
            const palette = await worker.buildPalette(sized, 4);
            const post = vi.spyOn((await import('node:worker_threads')).Worker.prototype, 'postMessage');
            try {
                const runs = [
                    () => worker.buildPalette(bareRgba, 8),
                    () => worker.buildClustering(bareRgba),
                    () => worker.quantize(bareRgba, 4),
                    () => worker.quantize(bareRgba, palette),
                    () => worker.quantizeToIndices(bareRgba, 4, { signal: AbortSignal.abort() }),
                ];
                for (const run of runs) {
                    let promise;
                    expect(() => {promise = run();}).not.toThrow();
                    await expect(promise).rejects.toMatchObject(rgbaError);
                }
                await expect(worker.buildPalette({ data: bareRgba, format: 'rgba' }, 4)).rejects.toMatchObject(sizeless);
                expect(post).not.toHaveBeenCalled();
            } finally {
                post.mockRestore();
            }
        } finally {
            await worker.terminate();
        }
    });

    it('leaves the caller\'s array intact when transfer: true is refused', async () => {
        const worker = createWorker({ transfer: true });
        try {
            const copy = bareRgba.slice();
            await expect(worker.buildPalette(copy, 8)).rejects.toMatchObject(rgbaError);
            expect(copy).toEqual(bareRgba);
        } finally {
            await worker.terminate();
        }
    });
});

describe('the image is checked before the options, in both entries', () => {
    it('reports a bare array before an option the worker entry refuses itself', async () => {
        const bad = { dither: { method: () => {} } };
        const worker = createWorker();
        try {
            for (const call of [() => buildPalette(bareRgba, 8, bad), () => worker.buildPalette(bareRgba, 8, bad), () => worker.quantize(bareRgba, 8, bad)]) {
                await expect(call()).rejects.toMatchObject(rgbaError);
            }
        } finally {
            await worker.terminate();
        }
    });

    it('reports an unknown image key before an invalid option, from both entries', async () => {
        const image = { data: new Uint8Array(16), format: 'rgba', width: 2, height: 2, bogus: 1 };
        const bad = { get colorSpace() { throw new Error('getter'); } };
        const fromMain = await buildPalette(image, 4, bad).catch((error) => error);
        expect(fromMain).toMatchObject({ code: 'invalid-argument', argument: 'image' });
        const worker = createWorker();
        try {
            const fromWorker = await worker.buildPalette(image, 4, bad).catch((error) => error);
            expect(fromWorker).toMatchObject({ code: fromMain.code, argument: fromMain.argument, message: fromMain.message });
        } finally {
            await worker.terminate();
        }
    });
});
