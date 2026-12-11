import { describe, it, expect, afterAll } from 'vitest';
import { performance } from 'perf_hooks';
import * as ac from '../dist/index.mjs';
import { createWorker } from '../dist/worker.mjs';
import { timeLimit } from './timeout.js';
import { plain } from './image.js';

// Noise with ~half a million distinct colours: clustering it takes most of a second, long enough to cancel.
const mulberry = (seed) => () => {
    seed = (seed + 0x6D2B79F5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};
const noise = (width, height, seed) => {
    const rnd = mulberry(seed), data = new Uint8Array(width * height * 4);
    for (let p = 0; p < width * height; p++) {data.set([rnd() * 256, rnd() * 256, rnd() * 256, 255], p * 4);}
    return { data, format: 'rgba', width, height };
};
const big = noise(800, 600, 1);
const small = noise(16, 16, 2);

const worker = createWorker();
afterAll(() => worker.terminate());

// Byte-for-byte equality; vitest's toEqual is far too slow for megabytes of typed array.
const same = (a, b) => Buffer.from(a.buffer, a.byteOffset, a.byteLength).equals(Buffer.from(b.buffer, b.byteOffset, b.byteLength));

const timed = async (promise) => {
    const start = performance.now();
    const settled = await promise.then((value) => ({ value }), (error) => ({ error }));
    return { ...settled, ms: performance.now() - start };
};

// How long the whole clustering takes when nothing interrupts it.
const whole = await timed(worker.buildClustering(big));

describe('a worker call with a signal or onProgress', () => {

    it('gives the same results, and reports progress', async () => {
        const calls = [];
        const options = { onProgress: (value) => calls.push(value), signal: new AbortController().signal };
        expect(plain(await worker.buildClustering(small, options))).toEqual(plain(await ac.buildClustering(small)));
        expect(plain(await worker.buildPalette(small, 4, options))).toEqual(plain(await ac.buildPalette(small, 4)));
        expect(await worker.quantize(small, 4, { ...options, dither: true })).toEqual(await ac.quantize(small, 4, { dither: true }));
        expect(plain(await worker.quantizeToIndices(small, 4, options))).toEqual(plain(await ac.quantizeToIndices(small, 4)));
        expect(calls[0]).toBe(0);
        expect(calls[calls.length - 1]).toBe(1);

        const bigCalls = [];
        const clustering = await worker.buildClustering(big, { onProgress: (value) => bigCalls.push(value) });
        expect(same(clustering.bytes, whole.value.bytes)).toBe(true);
        expect(bigCalls.length).toBeGreaterThan(10);
        for (let i = 1; i < bigCalls.length; i++) {expect(bigCalls[i]).toBeGreaterThan(bigCalls[i - 1]);}
        expect(bigCalls[bigCalls.length - 1]).toBe(1);
    }, timeLimit(60000));

    it('stops the worker when aborted mid-run, so the next call is not kept waiting', async () => {
        // The test only means something if the clustering is long enough to cancel (it takes ~1 s here).
        expect(whole.ms).toBeGreaterThan(150);
        const controller = new AbortController();
        const running = timed(worker.buildClustering(big, { signal: controller.signal, onProgress: (value) => {if (value > 0.3) {controller.abort();}} }));
        const { error } = await running;
        expect(error.name).toBe('AbortError');
        // A small call right behind it finishes long before the clustering would have.
        const next = await timed(worker.buildPalette(small, 4));
        expect(next.value.toJSON()).toEqual((await ac.buildPalette(small, 4)).toJSON());
        expect(next.ms).toBeLessThan(whole.ms * 0.4);
    }, timeLimit(60000));

    it('rejects at once with the reason, and a queued call that is cancelled never runs', async () => {
        const start = performance.now();
        const first = worker.buildClustering(big);
        const controller = new AbortController();
        const second = worker.buildClustering(big, { signal: controller.signal });
        const third = worker.buildPalette(small, 4);
        const reason = new Error('no longer needed');
        controller.abort(reason);
        await expect(second).rejects.toBe(reason);
        expect(performance.now() - start).toBeLessThan(whole.ms * 0.5);
        const firstResult = await first;
        const thirdResult = await third;
        const elapsed = performance.now() - start;
        // The cancelled clustering never ran: the three calls took about one clustering, not two.
        expect(elapsed).toBeLessThan(whole.ms * 1.6);
        expect(same(firstResult.bytes, whole.value.bytes)).toBe(true);
        expect(thirdResult.toJSON()).toEqual((await ac.buildPalette(small, 4)).toJSON());
    }, timeLimit(60000));

    it('skips cancelled calls queued behind mapping calls', async () => {
        // Ten slow mappings sent at once with the first nine cancelled at once should cost about one mapping: the queued
        // ones are skipped (and from 3.7.0 the one running, sliced, would stop too).
        const image = noise(300, 200, 3);
        const palette = (await ac.buildClustering(image)).getPalette(64);
        const dither = { method: 'ordered', steps: 32 };
        const one = await timed(worker.quantize(image, palette, { dither }));
        const controllers = Array.from({ length: 10 }, () => new AbortController());
        const calls = controllers.map((controller) => worker.quantize(image, palette, { dither, signal: controller.signal }));
        const cancelled = calls.slice(0, 9).map((call) => call.then(() => 'ran', (error) => error.name));
        controllers.slice(0, 9).forEach((controller) => controller.abort());
        const last = await timed(calls[9]);
        expect(await Promise.all(cancelled)).toEqual(Array(9).fill('AbortError'));
        expect(same(last.value.data, one.value.data)).toBe(true);
        expect(last.ms, `one mapping took ${one.ms.toFixed(0)} ms`).toBeLessThan(one.ms * 3);
    }, timeLimit(60_000));

    it('rejects a call whose signal is already aborted without sending or detaching anything', async () => {
        const moving = createWorker({ transfer: true });
        try {
            const controller = new AbortController();
            controller.abort();
            const image = { ...small, data: small.data.slice() };
            await expect(moving.buildClustering(image, { signal: controller.signal })).rejects.toMatchObject({ name: 'AbortError' });
            expect(image.data.length).toBe(small.data.length);
            await expect(moving.quantize(image, 4, { signal: controller.signal })).rejects.toMatchObject({ name: 'AbortError' });
            expect(image.data.length).toBe(small.data.length);
        } finally {
            await moving.terminate();
        }
    });

    it('works when mapping with a palette: quantize and quantizeToIndices', async () => {
        const palette = (await ac.buildClustering(small)).getPalette(4);
        const expected = await ac.quantize(small, palette);
        expect(await worker.quantize(small, palette, { signal: new AbortController().signal })).toEqual(expected);
        const progress = [];
        expect(await worker.quantize(small, palette, { onProgress: (v) => progress.push(v) })).toEqual(expected);
        expect(progress[progress.length - 1]).toBe(1);
        const aborted = new AbortController();
        aborted.abort();
        await expect(worker.quantize(small, palette, { signal: aborted.signal })).rejects.toMatchObject({ name: 'AbortError' });
        await expect(worker.quantizeToIndices(small, palette, { signal: aborted.signal })).rejects.toMatchObject({ name: 'AbortError' });
        expect((await worker.quantizeToIndices(small, palette, { signal: new AbortController().signal })).indices.length).toBe(256);
    }, timeLimit(60000));

    it('fails the call with the error of an onProgress that throws, and stops the worker, like the main thread', async () => {
        const start = performance.now();
        const error = await worker.buildClustering(big, { onProgress: (value) => {if (value > 0.2) {throw new Error('boom');}} }).catch((e) => e);
        expect(error.message).toBe('boom');
        // The clustering was cancelled, not run to the end: the next call is not kept waiting for it.
        const next = await timed(worker.buildPalette(small, 4));
        expect(next.value.toJSON()).toEqual((await ac.buildPalette(small, 4)).toJSON());
        // Cancelled at 20%, so well under the whole clustering's time; 0.85 leaves room for slow runners (the ASan job ran at 0.61).
        expect(performance.now() - start).toBeLessThan(whole.ms * 0.85);
        // a mapping call's callback that throws fails the call too
        await expect(worker.quantize(small, [0, 0, 0, 255, 255, 255], { onProgress: () => {throw new Error('boom again');} })).rejects.toThrow('boom again');
    }, timeLimit(60000));

    it('validates signal and onProgress on this side', async () => {
        await expect(worker.buildClustering(small, { signal: {} })).rejects.toMatchObject({ code: 'invalid-argument' });
        await expect(worker.buildClustering(small, { signal: { aborted: false } })).rejects.toMatchObject({ code: 'invalid-argument' });
        await expect(worker.buildPalette(small, 4, { onProgress: 3 })).rejects.toMatchObject({ code: 'invalid-argument' });
        await expect(worker.quantize(small, [0, 0, 0], { signal: 'no' })).rejects.toMatchObject({ code: 'invalid-argument' });
    });

});

describe('chooseFrom in a worker', () => {
    it('an aborted signal rejects with its reason', async () => {
        const clustering = await ac.buildClustering(noise(20, 20, 5));
        const palette = new Uint8Array(30).map((_, i) => (i * 37) & 255);
        const controller = new AbortController();
        controller.abort(new Error('stop'));
        await expect(worker.chooseFrom(clustering, palette, 3, { signal: controller.signal })).rejects.toThrow('stop');
        expect((await worker.chooseFrom(clustering, palette, 3, { signal: new AbortController().signal })).indices).toHaveLength(3);
    });
});
