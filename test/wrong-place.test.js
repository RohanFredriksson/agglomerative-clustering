// Palettes and clusterings in the wrong place (the 5.0 spec's table): each gets an invalid-argument error on the argument
// it was given as, saying how to make the right value, in both entries.
import { describe, it, expect, afterAll } from 'vitest';
import { buildClustering, buildPalette, quantize, quantizeToIndices, chooseFrom } from '../dist/index.mjs';
import { createWorker } from '../dist/worker.mjs';

const side = 16;
const data = new Uint8Array(side * side * 4).map((_, i) => (i % 4 === 3 ? 255 : (i * 29) & 255));
const image = { data, format: 'rgba', width: side, height: side };
const worker = createWorker();
afterAll(() => worker.terminate());

describe.each([['main entry', { quantize, quantizeToIndices, chooseFrom }], ['worker', worker]])('%s', (_, api) => {
    it('says a palette\'s structured clone must be rebuilt, where a palette goes', async () => {
        const clone = structuredClone(await buildPalette(image, 4));
        const error = { code: 'invalid-argument', argument: 'palette', message: expect.stringContaining('structured clone of a Palette becomes; rebuild it with new Palette(saved)') };
        await expect(api.quantize(image, clone)).rejects.toMatchObject(error);
        await expect(api.quantizeToIndices(image, clone)).rejects.toMatchObject(error);
        await expect(api.chooseFrom(await buildClustering(image), clone, 2)).rejects.toMatchObject(error);
    });

    it('says a clustering\'s clone, or stored bytes, must be wrapped, where a clustering goes', async () => {
        const clustering = await buildClustering(image);
        await expect(api.chooseFrom(structuredClone(clustering), [0, 0, 0, 255, 255, 255], 1)).rejects.toMatchObject({ code: 'invalid-argument', argument: 'clustering', message: expect.stringContaining('rebuild it with new Clustering(saved)') });
        await expect(api.chooseFrom(clustering.bytes, [0, 0, 0, 255, 255, 255], 1)).rejects.toMatchObject({ code: 'invalid-argument', argument: 'clustering', message: expect.stringContaining('wrap stored bytes with new Clustering(bytes)') });
        await expect(api.chooseFrom(await buildPalette(image, 2), [0, 0, 0], 1)).rejects.toMatchObject({ code: 'invalid-argument', argument: 'clustering' });
    });

    it('says to cut a clustering given as a palette, as a Clustering or as stored bytes', async () => {
        const clustering = await buildClustering(image);
        await expect(api.quantize(image, clustering)).rejects.toMatchObject({ code: 'invalid-argument', argument: 'palette', message: expect.stringContaining('getPalette(k)') });
        // Stored bytes start with the magic byte and are not whole colours, or are but are clearly a clustering.
        const bytes = clustering.bytes;
        const error = await api.quantize(image, bytes).catch((e) => e);
        expect(error).toMatchObject({ code: 'invalid-argument', argument: 'palette' });
        expect(error.message).toContain('new Clustering(bytes).getPalette(k)');
    });

    it('takes colorSpace only where a call clusters', async () => {
        const palette = await buildPalette(image, 4);
        const error = { code: 'invalid-argument', argument: 'options.colorSpace', message: "Invalid options: colorSpace applies only where a call clusters; a palette matches in its own space: new Palette(bytes, 'oklab')." };
        await expect(api.quantize(image, palette, { colorSpace: 'oklab' })).rejects.toMatchObject(error);
        // even when it equals the palette's own
        await expect(api.quantizeToIndices(image, palette, { colorSpace: 'rgb' })).rejects.toMatchObject(error);
        expect((await api.quantize(image, 4, { colorSpace: 'oklab' })).data.length).toBe(data.length);
    });

    it('has no width option, and says the image carries it', async () => {
        await expect(api.quantize(image, 4, { dither: true, width: side })).rejects.toMatchObject({ code: 'invalid-argument', argument: 'options.width', message: expect.stringContaining('An image carries its own width') });
    });
});
