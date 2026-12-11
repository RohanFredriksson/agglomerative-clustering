import { describe, it, expect, afterAll } from 'vitest';
import { execFile } from 'child_process';
import { promisify } from 'util';
import * as ac from '../dist/index.mjs';
import * as dropIn from '../dist/worker.mjs';
import { createWorker } from '../dist/worker.mjs';
import { timeLimit } from './timeout.js';
import { plain } from './image.js';

const width = 32, height = 24;
const bytes = new Uint8Array(width * height * 4);
const image = { data: bytes, format: 'rgba', width, height };
for (let p = 0; p < width * height; p++) {
    const x = p % width, y = Math.floor(p / width);
    bytes.set([x * 8, y * 10, (x * y) & 255, x % 9 === 0 ? 0 : x % 4 === 0 ? 100 : 255], p * 4);
}

const worker = createWorker();
afterAll(() => worker.terminate());

describe('a worker gives the same results as the main entry', () => {

    const raw = image;

    it('dithers with every method like the main entry', async () => {
        for (const dither of ['atkinson', 'ordered', { method: 'ordered', steps: 8 }]) {
            expect((await worker.quantize(raw, 8, { dither })).data, JSON.stringify(dither)).toEqual((await ac.quantize(raw, 8, { dither })).data);
        }
    });

    it('for clusterings, palettes, weights and info', async () => {
        const options = { colorSpace: 'oklab', precision: 6 };
        const clustering = await worker.buildClustering(image, options);
        expect(clustering).toBeInstanceOf(ac.Clustering);
        expect(clustering.toJSON()).toEqual((await ac.buildClustering(image, options)).toJSON());
        expect((await worker.buildPalette(image, 12, options)).toJSON()).toEqual((await ac.buildPalette(image, 12, options)).toJSON());
        // the clustering crosses as a value: its cuts run here, with no call to the worker
        expect(plain(clustering.getSwatches(7))).toEqual(plain((await ac.buildClustering(image, options)).getSwatches(7)));
    });

    it('for mapped images, in the type they were given', async () => {
        const clustering = await ac.buildClustering(image);
        const palette = await ac.buildPalette(image, 5, { colorSpace: 'oklab' });
        expect(await worker.quantize(image, 8)).toEqual(await ac.quantize(image, 8));
        expect(await worker.quantize(raw, 8, { dither: true })).toEqual(await ac.quantize(raw, 8, { dither: true }));
        expect(await worker.quantize(raw, clustering.getPalette(6))).toEqual(await ac.quantize(raw, clustering.getPalette(6)));
        expect(await worker.quantize(image, palette)).toEqual(await ac.quantize(image, palette));

        const imageData = new ImageData(new Uint8ClampedArray(bytes), width, height);
        const result = await worker.quantize(imageData, 8, { dither: 0.5 });
        expect(result).toBeInstanceOf(ImageData);
        expect([result.width, result.height]).toEqual([width, height]);
        expect(new Uint8Array(result.data.buffer)).toEqual(new Uint8Array((await ac.quantize(imageData, 8, { dither: 0.5 })).data.buffer));
    });

    it('for indexed output', async () => {
        const clustering = await ac.buildClustering(image);
        const palette = await ac.buildPalette(image, 5);
        expect(plain(await worker.quantizeToIndices(raw, 300, { transparent: true }))).toEqual(plain(await ac.quantizeToIndices(raw, 300, { transparent: true })));
        expect(plain(await worker.quantizeToIndices(image, clustering.getPalette(6)))).toEqual(plain(await ac.quantizeToIndices(image, clustering.getPalette(6))));
        expect(plain(await worker.quantizeToIndices(image, palette))).toEqual(plain(await ac.quantizeToIndices(image, palette)));
    });

    it('for many calls at once', async () => {
        const ks = Array.from({ length: 20 }, (_, i) => i + 1);
        const results = await Promise.all(ks.map((k) => worker.buildPalette(image, k)));
        for (const [i, k] of ks.entries()) {expect(results[i].toJSON()).toEqual((await ac.buildPalette(image, k)).toJSON());}
    });

    it('and the same errors', async () => {
        await expect(worker.quantize(image, 0)).rejects.toThrow('Invalid k');
        await expect(worker.buildClustering({ ...image, format: 'argb' })).rejects.toThrow('Invalid format');
        await expect(worker.buildClustering(null)).rejects.toThrow('Invalid image');
        await expect(worker.chooseFrom(new Uint8Array(5), [0, 0, 0], 1)).rejects.toThrow('Invalid clustering');
        await expect(worker.quantize(image, 4, { colour: 'rgb' })).rejects.toThrow("Invalid option 'colour'");
    });

});

describe('values cross both ways', () => {

    it('a palette keeps its colour space, and maps in it', async () => {
        // A smooth, photo-like image: nearest-colour matching differs between RGB and OKLab here (it would not for a few
        // well-separated colours, which would make this test pass for the wrong reason).
        const w = 80, h = 60, photo = new Uint8Array(w * h * 4);
        let seed = 3; const rnd = () => {seed = (seed + 0x6D2B79F5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296;};
        for (let p = 0; p < w * h; p++) {const x = p % w, y = Math.floor(p / w); photo.set([x * 3 + rnd() * 8, y * 4 + rnd() * 8, 128 + 100 * Math.sin(x / 9 + y / 13) + rnd() * 8, 255], p * 4);}
        const picture = { data: photo, format: 'rgba', width: w, height: h };

        const clustering = await worker.buildClustering(picture, { colorSpace: 'oklab' });
        const palette = clustering.getPalette(12);
        expect(palette.colorSpace).toBe('oklab');
        const inOklab = await ac.quantize(picture, palette);
        const inRgb = await ac.quantize(picture, palette.bytes);
        expect(inOklab).not.toEqual(inRgb);                                                 // the test can tell the spaces apart
        expect(await worker.quantize(picture, palette)).toEqual(inOklab);
        expect(await worker.quantize(picture, 12, { colorSpace: 'oklab' })).toEqual(inOklab);
        expect(await worker.quantize(picture, palette.bytes)).toEqual(inRgb);
        expect((await worker.quantizeToIndices(picture, palette)).indices).toEqual((await ac.quantizeToIndices(picture, palette)).indices);
    });

    it('a mapped image comes back in the type it was given', async () => {
        const imageData = new ImageData(new Uint8ClampedArray(bytes), width, height);
        const result = await worker.quantize(imageData, 4, { dither: true });
        expect(result).toBeInstanceOf(ImageData);
        expect(new Uint8Array(result.data.buffer)).toEqual(new Uint8Array((await ac.quantize(imageData, 4, { dither: true })).data.buffer));
        expect(await worker.quantize(image, 4)).toEqual(await ac.quantize(image, 4));
    });

    it('has no handles: cluster and load are gone', () => {
        expect(worker.cluster).toBeUndefined();
        expect(worker.load).toBeUndefined();
    });

});

describe('createWorker', () => {

    it('copies inputs by default, and transfers them with transfer: true', async () => {
        const copy = { ...image, data: bytes.slice() };
        await worker.buildPalette(copy, 4);
        expect(copy.data.length).toBe(bytes.length);
        const moving = createWorker({ transfer: true });
        const transferred = { ...image, data: bytes.slice() };
        expect((await moving.buildPalette(transferred, 4)).toJSON()).toEqual((await ac.buildPalette(image, 4)).toJSON());
        expect(transferred.data.length).toBe(0);
        await moving.terminate();
    });

    it('with transfer: true, copies images that are only part of their buffer, or whose buffer cannot be transferred', async () => {
        const moving = createWorker({ transfer: true });
        // A view into a larger buffer: transferring the buffer would empty the caller's other views of it.
        const shared = new Uint8Array(bytes.length * 2);
        shared.set(bytes);
        shared.set(bytes, bytes.length);
        const [first, second] = [shared.subarray(0, bytes.length), shared.subarray(bytes.length)];
        expect((await moving.buildPalette({ ...image, data: first }, 4)).toJSON()).toEqual((await ac.buildPalette(image, 4)).toJSON());
        expect([first.length, second.length]).toEqual([bytes.length, bytes.length]);
        expect(second).toEqual(bytes);
        // Small Node Buffers share a pool that can never be transferred.
        const pooled = Buffer.from(bytes.subarray(0, 64));
        const small = (data) => ({ data, format: 'rgba', width: 4, height: 4 });
        expect((await moving.buildPalette(small(pooled), 2)).toJSON()).toEqual((await ac.buildPalette(small(new Uint8Array(pooled)), 2)).toJSON());
        expect(pooled.length).toBe(64);
        // A buffer of its own is still transferred.
        const own = bytes.slice();
        await moving.buildClustering({ ...image, data: own });
        expect(own.length).toBe(0);
        await moving.terminate();
    });

    it('stops and restarts the shared worker', async () => {
        const first = await dropIn.buildPalette(image, 4);
        await dropIn.terminate();
        await dropIn.terminate();
        expect((await dropIn.buildPalette(image, 4)).toJSON()).toEqual(first.toJSON());
        await dropIn.terminate();
    });

    it('reports arguments that cannot be cloned as the main entry reports them, and keeps working', async () => {
        // The worker entry runs the main entry's own checks before posting (test/worker-validation.test.js compares them all),
        // so a function, Symbol or class where an option, k or a palette belongs never reaches structured cloning: every value
        // that passes the checks can be posted, which leaves the "cannot be sent" error as a safety net with no way in.
        const clustering = await ac.buildClustering(image);
        const cases = [
            [() => worker.buildPalette(image, 4, { bogus: () => {} }), 'options.bogus', "Invalid option 'bogus'"],
            [() => worker.buildPalette(image, Symbol('k')), 'k', 'Invalid k: '],
            [() => worker.chooseFrom(clustering, class Palette {}, 2), 'palette', 'Invalid palette: '],
        ];
        for (const [bad, argument, start] of cases) {
            const error = await bad().catch((caught) => caught);
            expect(error).toMatchObject({ code: 'invalid-argument', argument });
            expect(error.message.startsWith(start)).toBe(true);
            expect(error.message).not.toContain('cannot be sent');
        }
        await expect(worker.buildPalette(Promise.resolve(image), 4)).rejects.toMatchObject({ code: 'invalid-argument', argument: 'image' });
        expect((await worker.buildPalette(image, 4)).toJSON()).toEqual((await ac.buildPalette(image, 4)).toJSON());
    });

    it('validates its options', () => {
        expect(() => createWorker({ transfer: 'yes' })).toThrow('Invalid transfer');
        expect(() => createWorker({ threads: 2 })).toThrow("Invalid option 'threads'");
    });

    it('stops a worker that is still starting once, however many calls wait for it', async () => {
        // Found by the sixth round (3.0.0-beta.6): each waiting call terminated the started worker again, and in Node more
        // than ten of them printed a MaxListenersExceededWarning.
        const warnings = [];
        const listen = (warning) => warnings.push(warning);
        process.on('warning', listen);
        try {
            const starting = createWorker();
            const calls = Array.from({ length: 12 }, () => starting.buildPalette(image, 4).catch((error) => error.code));
            const first = starting.terminate();
            const second = starting.terminate();
            expect(second).toBe(first);
            await first;
            expect(await Promise.all(calls)).toEqual(Array(12).fill('worker-terminated'));
            await new Promise((done) => setTimeout(done, 50));
            expect(warnings.filter((warning) => warning.name === 'MaxListenersExceededWarning')).toEqual([]);
        } finally {
            process.off('warning', listen);
        }
    });

    it('rejects calls waiting on a terminated worker, and later calls', async () => {
        const doomed = createWorker();
        await doomed.init();
        const waiting = expect(doomed.buildPalette(image, 4)).rejects.toThrow('terminated');
        await doomed.terminate();
        await waiting;
        await expect(doomed.buildPalette(image, 4)).rejects.toThrow('terminated');
    });

});

describe('the drop-in module', () => {

    it('exports the main entry\'s functions, plus createWorker', () => {
        expect(Object.keys(dropIn).sort()).toEqual([...Object.keys(ac), 'createWorker', 'terminate'].sort());
    });

    it('runs them in a shared worker', async () => {
        expect(await dropIn.quantize(image, 6)).toEqual(await ac.quantize(image, 6));
    });

    it('settles init when the worker\'s module is ready', async () => {
        const fresh = createWorker();
        try {
            await expect(fresh.init()).resolves.toBeUndefined();
        } finally {
            await fresh.terminate();
        }
    });

    it('never keeps a Node process alive while idle', async () => {
        const script = `import { buildPalette } from ${JSON.stringify(new URL('../dist/worker.mjs', import.meta.url).href)};
            console.log((await buildPalette({ data: new Uint8Array([1, 2, 3, 255, 200, 100, 0, 255]), format: 'rgba', width: 2, height: 1 }, 2)).size);`;
        const { stdout } = await promisify(execFile)(process.execPath, ['--input-type=module', '-e', script], { timeout: timeLimit(20_000) });
        expect(stdout.trim()).toBe('2');
    }, timeLimit(30_000));

});

describe('chooseFrom in a worker', () => {
    let seed = 11;
    const threads = new Uint8Array(120 * 3).map(() => (seed = (seed * 16807) % 2147483647) % 256);
    const failure = (promise) => promise.then(() => null, (error) => error);

    it('gives what the main entry gives', async () => {
        const clustering = await ac.buildClustering(image);
        for (const options of [undefined, { colorSpace: 'rgb' }, { colorSpace: 'oklab' }]) {
            const got = await worker.chooseFrom(clustering, threads, 8, options);
            expect(plain(got)).toEqual(plain(await ac.chooseFrom(clustering, threads, 8, options)));
            expect(got.palette).toBeInstanceOf(ac.Palette);
            expect(got.palette.colorSpace).toBe('rgb');
        }
        // the result keeps the space of the palette it was chosen from
        const oklab = new ac.Palette(threads, 'oklab');
        expect((await worker.chooseFrom(clustering, oklab, 8)).palette.colorSpace).toBe('oklab');
    });

    it('rejects as the main entry does', async () => {
        const clustering = await ac.buildClustering(image);
        const cases = [
            (c) => c.chooseFrom(clustering, new Uint8Array(0), 1),
            (c) => c.chooseFrom(clustering, new Uint8Array(7), 1),
            (c) => c.chooseFrom(clustering, threads, 0),
            (c) => c.chooseFrom(clustering, threads, 2.5),
            (c) => c.chooseFrom(clustering, threads, '4'),
            (c) => c.chooseFrom(clustering, threads, 121),
            (c) => c.chooseFrom(clustering, threads, 4, { colorSpace: 'lab' }),
            (c) => c.chooseFrom(clustering, threads, 4, { onProgress() {} }),
            (c) => c.chooseFrom(clustering, threads, 4, { dither: true }),
            (c) => c.chooseFrom(clustering.bytes, threads, 4),
            (c) => c.chooseFrom(clustering.toJSON(), threads, 4),
        ];
        for (const call of cases) {
            const expected = await failure(call(ac));
            const error = await failure(call(worker));
            expect(error, String(call)).not.toBeNull();
            expect(error).toMatchObject({ code: expected.code, argument: expected.argument, message: expected.message });
        }
    });
});
