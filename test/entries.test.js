// IndexedImage.entries (4.5.0): the same bytes as `palette`, under the name 5.0 gives them (where `palette` becomes the
// colours without the transparent entry). Every call that returns indices gives it, on both entries, through a worker of
// your own, the shared worker and the handles.
import { describe, it, expect, afterAll } from 'vitest';
import * as ac from '../dist/index.mjs';
import * as workerEntry from '../dist/worker.mjs';

const w = 32, h = 24, photo = new Uint8Array(w * h * 4);
for (let p = 0; p < w * h; p++) {const x = p % w, y = Math.floor(p / w); photo.set([x * 7, y * 9, (x * y) & 255, p % 5 === 0 ? 0 : 255], p * 4);}
const image = { data: photo, format: 'rgba', width: w, height: h };

const worker = workerEntry.createWorker();
afterAll(() => {worker.terminate(); workerEntry.terminate();});

const sameAsPalette = (result) => {
    expect(result.entries).toBeInstanceOf(ac.Palette);
    expect(result.entries.colorSpace).toBe(result.palette.colorSpace);
    expect(Array.from(result.entries)).toEqual(Array.from(result.palette));
    expect(result.entries, 'one object, on every entry').toBe(result.palette);
};

describe('IndexedImage.entries', () => {

    it.each([['main entry', ac], ['createWorker()', worker], ['shared worker', workerEntry]])('equals palette in every call that returns indices (%s)', async (_, api) => {
        const palette = await ac.buildPalette(image, 6, { colorSpace: 'oklab' });
        for (const transparent of [true, false]) {
            sameAsPalette(await api.quantizeToIndices(image, 8, { transparent }));
            sameAsPalette(await api.quantizeToIndices(image, palette, { transparent }));
            sameAsPalette(await api.quantizeToIndicesWithPalette(image, palette, { transparent }));
        }
    });

    it('equals palette from a clustering and from both kinds of handle', async () => {
        const clustering = await ac.buildClustering(image, { transparent: true });
        sameAsPalette(await clustering.quantizeToIndices(image, 8));
        const handle = await worker.cluster(image, { transparent: true });
        sameAsPalette(await handle.quantizeToIndices(8));
        sameAsPalette(await handle.quantizeToIndicesWithPalette(await clustering.getPalette(4)));
        const loaded = await worker.load(clustering);
        sameAsPalette(await loaded.quantizeToIndices(image, 8));
        await handle.release();
        await loaded.release();
    });

    it('holds the transparent entry, which colors leaves out', async () => {
        const result = await ac.quantizeToIndices(image, 8, { transparent: true });
        expect(result.transparentIndex).toBe(result.entries.length / 3 - 1);
        expect(result.colors.length).toBe(result.entries.length - 3);
    });
});
