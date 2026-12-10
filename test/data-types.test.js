// What a Palette's colour space and a Clustering's recorded cutoff mean when mapping, across entries and realms. The
// values themselves (fields, copies, cloning, instanceof) are in values.test.js.
import { describe, it, expect } from 'vitest';
import * as ac from '../dist/index.mjs';
import * as workerEntry from '../dist/worker.mjs';
import { rgba, rgb, plain } from './image.js';

const { Palette, Clustering } = ac;

// A smooth image, so RGB and OKLab matching give different results (the tests that follow tell the spaces apart).
const w = 64, h = 48, pixels = new Uint8Array(w * h * 4);
let seed = 7; const rnd = () => {seed = (seed + 0x6D2B79F5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296;};
for (let p = 0; p < w * h; p++) {const x = p % w, y = Math.floor(p / w); pixels.set([x * 3 + rnd() * 8, y * 4 + rnd() * 8, 128 + 100 * Math.sin(x / 9 + y / 13) + rnd() * 8, 255], p * 4);}
const photo = rgba(pixels, w);

describe('a Palette\'s colour space', () => {

    it('comes from where it was made, in every call that returns a palette', async () => {
        for (const colorSpace of ['rgb', 'oklab']) {
            const clustering = await ac.buildClustering(photo, { colorSpace });
            expect((await ac.buildPalette(photo, 5, { colorSpace })).colorSpace).toBe(colorSpace);
            expect(clustering.getPalette(5).colorSpace).toBe(colorSpace);
            expect(clustering.getSwatches(5).palette.colorSpace).toBe(colorSpace);
            expect((await ac.quantizeToIndices(photo, 5, { colorSpace })).palette.colorSpace).toBe(colorSpace);
            expect((await ac.quantizeToIndices(photo, clustering.getPalette(5))).palette.colorSpace).toBe(colorSpace);
        }
        expect((await ac.buildPalette(photo, 5)).colorSpace).toBe('rgb');
    });

    it('is where it is matched; plain bytes match in RGB, and new Palette gives bytes a space', async () => {
        const oklab = await ac.buildPalette(photo, 12, { colorSpace: 'oklab' });
        const inOklab = await ac.quantize(photo, oklab);
        const inRgb = await ac.quantize(photo, oklab.bytes);
        expect(inOklab.data).not.toEqual(inRgb.data);                               // the image can tell the spaces apart
        expect(await ac.quantize(photo, new Palette(oklab.bytes, 'oklab'))).toEqual(inOklab);
        expect(await ac.quantize(photo, new Palette(oklab, 'rgb'))).toEqual(inRgb);
        expect((await ac.quantizeToIndices(photo, oklab)).indices).toEqual((await ac.quantizeToIndices(photo, new Palette(oklab.bytes, 'oklab'))).indices);
        // a count matches in the space it clusters in, which is what its palette carries
        const clustering = await ac.buildClustering(photo, { colorSpace: 'oklab' });
        expect(await ac.quantize(photo, clustering.getPalette(12))).toEqual(await ac.quantize(photo, 12, { colorSpace: 'oklab' }));
    });

    it('crosses a worker both ways', async () => {
        const worker = workerEntry.createWorker();
        try {
            const palette = await worker.buildPalette(photo, 12, { colorSpace: 'oklab' });
            expect(palette).toBeInstanceOf(Palette);
            expect(plain(palette)).toEqual(plain(await ac.buildPalette(photo, 12, { colorSpace: 'oklab' })));
            const clustering = await worker.buildClustering(photo, { colorSpace: 'oklab' });
            expect(clustering).toBeInstanceOf(Clustering);
            expect(clustering.getSwatches(12).palette.colorSpace).toBe('oklab');
            expect((await worker.quantizeToIndices(photo, 12, { colorSpace: 'oklab' })).palette.colorSpace).toBe('oklab');
            // the palette argument crosses with its colour space
            expect(await worker.quantize(photo, palette)).toEqual(await ac.quantize(photo, palette));
            expect(await worker.quantize(photo, palette.bytes)).toEqual(await ac.quantize(photo, palette.bytes));
            expect((await worker.quantizeToIndices(photo, palette)).palette.colorSpace).toBe('oklab');
            // and a clustering is rejected as a palette before posting
            expect(await worker.quantize(photo, clustering).catch((e) => e.argument)).toBe('palette');
        } finally {
            await worker.terminate();
        }
    });

});

describe('the transparent cutoff a clustering was made with', () => {
    const spriteBytes = new Uint8Array(400 * 4);
    for (let i = 0; i < 400; i++) {spriteBytes.set([(i * 7) & 255, (i * 13) & 255, (i * 29) & 255, [0, 90, 150, 255][i % 4]], i * 4);}
    const sprite = rgba(spriteBytes, 20);

    it('is recorded, and reported by getClusteringInfo', async () => {
        const cutoff = async (options) => (await ac.buildClustering(sprite, options)).getClusteringInfo().transparent;
        expect(await cutoff()).toBe(false);
        expect(await cutoff({ transparent: true })).toBe(128);
        expect(await cutoff({ transparent: 200 })).toBe(200);
        expect(await cutoff({ transparent: false })).toBe(false);
        // an RGB image has no alpha for a cutoff to apply to, so none is recorded
        expect((await ac.buildClustering(rgb(new Uint8Array(30)))).getClusteringInfo().transparent).toBe(false);
    });

    it('passed to quantizeToIndices with k - 1 colours, gives what quantizeToIndices with k gives', async () => {
        for (const cutoff of [true, 128, 200]) {
            const clustering = await ac.buildClustering(sprite, { transparent: cutoff });
            const { transparent } = clustering.getClusteringInfo();
            const viaClustering = await ac.quantizeToIndices(sprite, clustering.getPalette(7), { transparent });
            expect(plain(viaClustering)).toEqual(plain(await ac.quantizeToIndices(sprite, 8, { transparent: cutoff })));
        }
    });

    it('is carried by a clustering from a worker', async () => {
        const worker = workerEntry.createWorker();
        try {
            expect((await worker.buildClustering(sprite, { transparent: 200 })).getClusteringInfo().transparent).toBe(200);
        } finally {
            await worker.terminate();
        }
    });
});

describe('typed arrays from another realm', () => {
    it('are read as bytes, for pixels, palettes and stored clusterings', async () => {
        const vm = await import('vm');
        const foreign = vm.runInNewContext('new Uint8Array(64).map((_, i) => (i * 37) & 255)');
        expect(foreign instanceof Uint8Array).toBe(false);                         // the reason instanceof is not enough
        expect((await ac.buildPalette(rgba(foreign), 3)).size).toBeGreaterThan(0);
        const palette = vm.runInNewContext('new Uint8Array([10, 20, 30, 200, 100, 50])');
        expect((await ac.quantize(rgba(foreign), palette)).data.length).toBe(64);
        const stored = vm.runInNewContext('(bytes) => new Uint8Array(bytes)')((await ac.buildClustering(rgba(foreign))).bytes);
        expect(new Clustering(stored).getClusteringInfo().maxColors).toBeGreaterThan(0);
        expect(new Palette(palette).size).toBe(2);
    });
});
