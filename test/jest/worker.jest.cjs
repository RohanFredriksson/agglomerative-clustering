// Run by test/jest.test.js under Jest's default CommonJS mode (node and jsdom environments): the worker entry's CommonJS
// build (dist/worker.cjs) starts its worker thread from worker-thread.mjs, which Node runs itself, outside Jest's modules.
const { buildPalette, createWorker, terminate, isCodedError, Palette } = require('agglomerative-clustering/worker');
const main = require('agglomerative-clustering');

// Red, blue, green, red.
const image = { data: new Uint8Array([255, 0, 0, 255, 0, 0, 255, 255, 0, 255, 0, 255, 255, 0, 0, 255]), format: 'rgba', width: 2, height: 2 };

afterAll(() => terminate());

test('runs the shared worker, with the same results as the main entry', async () => {
    const palette = await buildPalette(image, 3);
    expect(palette).toBeInstanceOf(Palette);
    expect(palette.toJSON()).toEqual((await main.buildPalette(image, 3)).toJSON());
});

test('the engine calls work on the shared exports and on a worker', async () => {
    const entry = require('agglomerative-clustering/worker');
    const worker = createWorker();
    try {
        for (const name of ['buildClustering', 'buildPalette', 'quantize', 'quantizeToIndices', 'chooseFrom']) {
            expect(typeof entry[name]).toBe('function');
            expect(typeof worker[name]).toBe('function');
        }
        expect((await worker.buildPalette(image, 3)).toJSON()).toEqual((await main.buildPalette(image, 3)).toJSON());
    } finally {
        await worker.terminate();
    }
});

test('runs a worker of its own, and reports its errors with codes', async () => {
    const worker = createWorker();
    try {
        expect((await worker.quantize(image, 2)).data.length).toBe(image.data.length);
        const error = await worker.buildPalette(image, 0).catch((caught) => caught);
        expect(isCodedError(error)).toBe(true);
        expect(error).toMatchObject({ code: 'invalid-argument', argument: 'k' });
    } finally {
        await worker.terminate();
    }
});
