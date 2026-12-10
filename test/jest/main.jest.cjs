// Run by test/jest.test.js under Jest's default CommonJS mode (node and jsdom environments).
const { buildPalette, buildClustering, quantize, quantizeToIndices, Clustering, Palette, version } = require('agglomerative-clustering');

// Red, blue, green, red.
const image = { data: new Uint8Array([255, 0, 0, 255, 0, 0, 255, 255, 0, 255, 0, 255, 255, 0, 0, 255]), format: 'rgba', width: 2, height: 2 };

test('loads the WebAssembly module and clusters', async () => {
    expect(typeof version).toBe('string');
    expect(Array.from((await buildPalette(image, 3)).bytes).sort()).toEqual([0, 0, 0, 0, 0, 0, 255, 255, 255]);
    const clustering = await buildClustering(image);
    expect(clustering).toBeInstanceOf(Clustering);
    expect(new Clustering(clustering.bytes).getPalette(2).size).toBe(2);
    expect(clustering.getPalette(2)).toBeInstanceOf(Palette);
});

test('the engine calls work in Jest\'s module system too', async () => {
    const ac = require('agglomerative-clustering');
    for (const name of ['buildClustering', 'buildPalette', 'quantize', 'quantizeToIndices', 'chooseFrom']) {expect(typeof ac[name]).toBe('function');}
    expect((await ac.buildPalette(image, 3)).size).toBeGreaterThan(0);
});

test('maps pixels', async () => {
    expect((await quantize(image, 2)).data.length).toBe(image.data.length);
    const { indices } = await quantizeToIndices(image, [255, 0, 0, 0, 0, 255]);
    expect(Array.from(indices)).toEqual([0, 1, 1, 0]);
});

test('gives the coded errors', async () => {
    await expect(buildPalette(image, 0)).rejects.toMatchObject({ code: 'invalid-argument', argument: 'k' });
});
