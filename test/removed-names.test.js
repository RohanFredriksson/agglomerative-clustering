// Names that majors removed, in both entries. 4.0 removed the names 3.4 and 3.8 deprecated: the get… functions that
// cluster an image, and the …FromClustering functions. 5.0 removed the …WithPalette functions and buildSwatches (a palette,
// or a clustering's getSwatches, takes their place), the methods on a clustering that map an image (quantize and
// quantizeToIndices take its palette instead; chooseFrom is a function), and worker handles (cluster, load, release, the
// handle… wire names and the invalid-handle code). docs/migrating.md has the replacement for each. What stays: the cuts on
// a clustering, which keep the get… names.
import { describe, it, expect, afterAll } from 'vitest';
import { createRequire } from 'node:module';
import { readFileSync, readdirSync, writeFileSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import * as main from '../dist/index.mjs';
import * as workerEntry from '../dist/worker.mjs';
import { timeLimit } from './timeout.js';

const require = createRequire(import.meta.url);
const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const removedIn4 = ['getClustering', 'getPalette', 'getSwatches', 'getPaletteFromClustering', 'getSwatchesFromClustering', 'getClusteringInfo', 'quantizeFromClustering', 'quantizeToIndicesFromClustering'];
const removedIn5 = ['buildSwatches', 'quantizeWithPalette', 'quantizeToIndicesWithPalette'];
const removed = [...removedIn4, ...removedIn5];
const handleWireNames = ['cluster', 'load', 'release', 'handleGetClustering', 'handleGetPalette', 'handleGetSwatches', 'handleGetClusteringInfo', 'handleChooseFrom', 'handleQuantize', 'handleQuantizeToIndices', 'handleQuantizeImage', 'handleQuantizeToIndicesImage', 'handleQuantizeWithPalette', 'handleQuantizeToIndicesWithPalette'];
const image = { data: new Uint8Array(4 * 64).map((_, i) => (i * 37 + 11) & 255), format: 'rgba', width: 8, height: 8 };

afterAll(() => workerEntry.terminate());

describe('the removed names', () => {

    it('are not exported by either entry, in either module system', () => {
        const entries = { main, workerEntry, 'index.cjs': require('../dist/index.cjs'), 'worker.cjs': require('../dist/worker.cjs') };
        for (const [label, entry] of Object.entries(entries)) {
            for (const name of removed) {expect(Object.keys(entry), `${label} exports ${name}`).not.toContain(name);}
            for (const name of ['buildClustering', 'buildPalette', 'quantize', 'quantizeToIndices', 'chooseFrom']) {expect(typeof entry[name], `${label} ${name}`).toBe('function');}
        }
    });

    it('are not on a worker instance, which has no handles', () => {
        const worker = workerEntry.createWorker();
        try {
            for (const name of [...removed, 'cluster', 'load']) {expect(worker[name], `worker.${name}`).toBeUndefined();}
        } finally {
            worker.terminate();
        }
    });

    it('leave the cuts on Clustering, and only them', async () => {
        const clustering = await main.buildClustering(image);
        for (const name of ['getPalette', 'getSwatches', 'getClusteringInfo', 'toJSON']) {
            expect(typeof clustering[name], `clustering.${name}`).toBe('function');
        }
        for (const name of ['quantize', 'quantizeToIndices', 'chooseFrom']) {
            expect(clustering[name], `clustering.${name}`).toBeUndefined();
        }
    });

    it('drop invalid-handle from the error codes', () => {
        expect(main.errorCodes).not.toContain('invalid-handle');
    });

    it('are not in the built files, as a function, an export or a wire name', () => {
        const dist = join(root, 'dist');
        const files = readdirSync(dist).filter((file) => /\.(mjs|cjs)$/.test(file) && !/^clustering\./.test(file));
        expect(files.length).toBeGreaterThan(4);
        for (const file of files) {
            const text = readFileSync(join(dist, file), 'utf8');
            for (const name of ['getPaletteFromClustering', 'getSwatchesFromClustering', ...removedIn5, ...handleWireNames.filter((name) => name.startsWith('handle'))]) {
                expect(new RegExp(`\\b${name}\\b`).test(text), `${file} still has ${name}`).toBe(false);
            }
            expect(text.includes("'invalid-handle'"), `${file} still has invalid-handle`).toBe(false);
            expect(/export\s+(const|function)\s+(getClustering|getPalette|getSwatches|getClusteringInfo)\b/.test(text), `${file} exports a removed name`).toBe(false);
            expect(/\bexports\.(getClustering|getPalette|getSwatches|getClusteringInfo|quantizeFromClustering|quantizeToIndicesFromClustering)\b/.test(text), `${file} exports a removed name (CommonJS)`).toBe(false);
        }
    });

    it('are not called in the user docs (the migration notes name them on purpose)', () => {
        const docs = ['README.md', 'docs/api.md', 'docs/guides.md', 'docs/environments.md', 'docs/performance.md', 'docs/troubleshooting.md', 'docs/how-it-works.md', 'docs/stability.md'];
        const calls = [
            /\bgetPaletteFromClustering\b/, /\bgetSwatchesFromClustering\b/, /\bquantizeFromClustering\b/, /\bquantizeToIndicesFromClustering\b/, /(?<![.\w])getClusteringInfo\(\s*c/, /\bworker\.getClusteringInfo\b/,
            /\bbuildSwatches\b/, /\bquantizeWithPalette\b/, /\bquantizeToIndicesWithPalette\b/, /\bclustering\.(quantize|quantizeToIndices|chooseFrom)\(/,
            /\bworker\.(cluster|load)\(/, /\bhandle\.(release|getPalette|quantize)\b/, /\binvalid-handle\b/,
        ];
        for (const file of docs) {
            const text = readFileSync(join(root, file), 'utf8');
            for (const pattern of calls) {expect(pattern.test(text), `${file} names a removed function (${pattern})`).toBe(false);}
        }
    });

    it('are not named by error messages and hints', async () => {
        const clustering = await main.buildClustering(image);
        const palette = await main.buildPalette(image, 2);
        const messages = [
            (await main.buildPalette(clustering, 4).catch((e) => e)).message,
            (await main.buildPalette(palette, 4).catch((e) => e)).message,
            (await main.quantize(image, clustering).catch((e) => e)).message,
            (await main.chooseFrom(clustering.bytes, palette, 1).catch((e) => e)).message,
            (() => {try {clustering.getPalette(4, {});} catch (e) {return e.message;}})(),
            (() => {try {new main.Clustering(new Uint8Array(9));} catch (e) {return e.message;}})(),
        ];
        for (const message of messages) {
            expect(message).toBeTruthy();
            for (const name of removed) {expect(message, message).not.toMatch(new RegExp(`(?<![.\\w])${name}\\b`));}
            expect(message).not.toMatch(/clustering\.(quantize|quantizeToIndices|chooseFrom)\(/);
        }
        expect(messages[0]).toContain('clustering.getPalette(k)');
        expect(messages[2]).toContain('clustering.getPalette(k)');
    });

    it('give a palette passed to new Clustering the same hint as the functions', () => {
        const palette = new main.Palette(new Uint8Array(30));
        expect(() => new main.Clustering(palette)).toThrow(expect.objectContaining({ code: 'invalid-clustering', argument: 'clustering', message: expect.stringContaining('this is a palette, not a clustering') }));
    });

});

describe('a worker script from another version', () => {

    // The first message to every worker asks which version its script is. Stub threads, in the reply shape worker-thread.js
    // posts: `reply(method)` is what each stub says to a call.
    const stub = (reply) => {
        const folder = mkdtempSync(join(tmpdir(), 'old-worker-'));
        const script = join(folder, 'worker-thread.mjs');
        writeFileSync(script, `
            import { parentPort } from 'node:worker_threads';
            const unknown = (method) => ({ error: { name: 'Error', message: "Unknown method '" + method + "'.", code: 'invalid-argument', argument: undefined, stack: 'Error: stub' } });
            const reply = ${reply};
            parentPort.on('message', ({ id, method }) => parentPort.postMessage({ id, ...reply(method, unknown) }));
        `);
        return { script, done: () => rmSync(folder, { recursive: true, force: true }) };
    };
    const calls = (worker) => [() => worker.buildPalette(image, 4), () => worker.buildClustering(image), () => worker.quantize(image, 4)];
    const message = (theirs) => `The worker script is from another version of agglomerative-clustering (${theirs}; this is ${main.version}). Serve all of the package's dist/ files from this version.`;

    // A thread from before 3.4 has no build… names and no handshake: it answers every call as a method it doesn't know.
    it('that knows no handshake or build… names rejects every call with worker-failed, and does not hang', async () => {
        const { script, done } = stub("(method, unknown) => unknown(method)");
        const worker = workerEntry.createWorker({ script });
        try {
            for (const call of calls(worker)) {
                const error = await call().catch((caught) => caught);
                expect(error.code).toBe('worker-failed');
                expect(error.argument).toBeUndefined();
                expect(error.message).toBe(message('an older one'));
            }
        } finally {
            await worker.terminate();
            done();
        }
    }, timeLimit(5000));

    it('that reports another version is named, for calls made at once too', async () => {
        const { script, done } = stub("(method, unknown) => method === 'handshake' ? { result: '3.8.0' } : { result: null }");
        const worker = workerEntry.createWorker({ script });
        try {
            const errors = await Promise.all(calls(worker).map((call) => call().catch((caught) => caught)));
            for (const error of errors) {
                expect(error.code).toBe('worker-failed');
                expect(error.message).toBe(message('3.8.0'));
            }
            // later calls fail the same way, and don't run
            await expect(worker.buildPalette(image, 4)).rejects.toMatchObject({ code: 'worker-failed', message: message('3.8.0') });
        } finally {
            await worker.terminate();
            done();
        }
    }, timeLimit(5000));

    // A 3.4 to 3.8 thread routes the build… names (its method table is every function the main entry exports), so without
    // the handshake its calls would run, and its options table, which doesn't know them, would drop signals and progress.
    it('like a 3.4 to 3.8 thread, which accepts build… calls, rejects with worker-failed instead of running them', async () => {
        const { script, done } = stub("(method, unknown) => method.startsWith('build') ? { result: null } : unknown(method)");
        const worker = workerEntry.createWorker({ script });
        try {
            for (const call of calls(worker)) {
                await expect(call()).rejects.toMatchObject({ code: 'worker-failed', message: message('an older one') });
            }
        } finally {
            await worker.terminate();
            done();
        }
    }, timeLimit(5000));

    // terminate() while the first call waits for the worker to start and answer the handshake is a termination, not a mismatch.
    it('terminated during the handshake rejects with worker-terminated', async () => {
        for (const delay of [0, 20]) {
            const worker = workerEntry.createWorker();
            const pending = [worker.buildPalette(image, 4), worker.buildClustering(image)].map((call) => call.catch((caught) => caught));
            await new Promise((resolve) => setTimeout(resolve, delay));
            await worker.terminate();
            for (const error of await Promise.all(pending)) {
                expect(error.code, `after ${delay} ms`).toBe('worker-terminated');
            }
        }
    }, timeLimit(10000));

    it('is not a problem for the package\'s own thread: calls, progress and cancels work', async () => {
        const worker = workerEntry.createWorker();
        try {
            const fractions = [];
            expect((await worker.buildPalette(image, 4, { onProgress: (fraction) => fractions.push(fraction) })).toJSON()).toEqual((await main.buildPalette(image, 4)).toJSON());
            expect(fractions.length).toBeGreaterThan(0);
            const controller = new AbortController();
            const call = worker.buildClustering(image, { signal: controller.signal });
            controller.abort();
            await expect(call).rejects.toMatchObject({ name: 'AbortError' });
        } finally {
            await worker.terminate();
        }
    }, timeLimit(20000));

});
