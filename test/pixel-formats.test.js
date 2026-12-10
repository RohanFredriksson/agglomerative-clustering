// The 4-byte image formats. BGRA images ({ data, format: 'bgra' }) are read and returned in their own channel order, and
// otherwise behave exactly like the same image as RGBA: the same clusterings, palettes, swatches, info and indices, and
// mapped output that is the RGBA output with R and B swapped. 'rgbx' and 'bgrx' have a padding byte where alpha would be:
// they behave exactly like the same pixels as 'rgb', whatever that byte holds, and mapped output writes 255 there.
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import * as ac from '../dist/index.mjs';
import * as dropIn from '../dist/worker.mjs';
import { createWorker } from '../dist/worker.mjs';
import { KODAK_IMAGES, ensureImage, getImageRgba } from '../fixtures/kodak.js';
import { timeLimit } from './timeout.js';
import { plain } from './image.js';

// Swaps bytes 0 and 2 of every 4-byte pixel: RGBA to BGRA, and back.
const toBgra = (pixels) => {
    const out = new Uint8Array(pixels);
    for (let i = 0; i < out.length; i += 4) {out[i] = pixels[i + 2]; out[i + 2] = pixels[i];}
    return out;
};

// Byte-for-byte equality of two typed arrays (vitest's deep equality is slow on megabytes): 0 when equal.
const compare = (a, b) => Buffer.compare(Buffer.from(a.buffer, a.byteOffset, a.byteLength), Buffer.from(b.buffer, b.byteOffset, b.byteLength));

const width = 32, height = 24;
const synthetic = new Uint8Array(width * height * 4);
for (let p = 0; p < width * height; p++) {
    const x = p % width, y = Math.floor(p / width);
    synthetic.set([x * 8, y * 10, (x * y) & 255, x % 9 === 0 ? 0 : x % 4 === 0 ? 100 : 255], p * 4);
}
const opaque = synthetic.map((v, i) => i % 4 === 3 ? 255 : v);

const optionSets = [{}, { colorSpace: 'oklab' }, { precision: 6 }, { alpha: 'ignore' }, { transparent: true }, { transparent: 200 }];
const ditherSets = [false, true, 'atkinson', 'ordered', { method: 'ordered', steps: 8 }];

const pair = (data, w, h) => ({
    rgba: { data, format: 'rgba', width: w, height: h },
    bgra: { data: toBgra(data), format: 'bgra', width: w, height: h },
});

const images = { synthetic: pair(synthetic, width, height), opaque: pair(opaque, width, height) };
// Each image with the option sets it is checked under. Kodak is opaque, so the alpha options add nothing there, and
// clustering a photo takes about a second, so it gets fewer.
const cases = { synthetic: optionSets, opaque: optionSets, kodak: [{}, { colorSpace: 'oklab', precision: 6 }, { transparent: true }] };
// Clusterings, made once per image, option set and format: [name, options, rgba clustering, bgra clustering].
const clustered = [];
beforeAll(async () => {
    const { rgba, width: w, height: h } = await getImageRgba(await ensureImage(KODAK_IMAGES[4]));
    images.kodak = pair(rgba, w, h);
    for (const [name, sets] of Object.entries(cases)) {
        for (const o of sets) {clustered.push([name, o, await ac.buildClustering(images[name].rgba, o), await ac.buildClustering(images[name].bgra, o)]);}
    }
}, timeLimit(300_000));

// The one-shot functions cluster on every call, so they run on the small images only.
const small = ['synthetic', 'opaque'];

describe('BGRA input behaves as the same image in RGBA', () => {

    it('clusters BGRA exactly as RGBA', () => {
        for (const [name, o, fromRgba, fromBgra] of clustered) {expect(compare(fromBgra.bytes, fromRgba.bytes), `${name} ${JSON.stringify(o)}`).toBe(0);}
    });

    it('cuts, weighs and describes BGRA as RGBA', async () => {
        for (const name of small) {
            const { rgba, bgra } = images[name];
            for (const o of optionSets) {
                const label = `${name} ${JSON.stringify(o)}`;
                expect(plain(await ac.buildPalette(bgra, 16, o)), label).toEqual(plain(await ac.buildPalette(rgba, 16, o)));
            }
        }
        for (const [name, o, fromRgba, fromBgra] of clustered) {
            expect(fromBgra.getClusteringInfo(), `${name} ${JSON.stringify(o)}`).toEqual(fromRgba.getClusteringInfo());
            expect(plain(fromBgra.getSwatches(16)), `${name} ${JSON.stringify(o)}`).toEqual(plain(fromRgba.getSwatches(16)));
        }
    });

    it('indexes BGRA as RGBA', async () => {
        for (const [name, o, clustering] of clustered) {
            const { rgba, bgra } = images[name];
            const palette = clustering.getPalette(12);
            const transparent = o.transparent ? { transparent: o.transparent } : {};
            for (const dither of ditherSets) {
                const label = `${name} ${JSON.stringify(o)} ${JSON.stringify(dither)}`;
                const calls = [
                    (image) => ac.quantizeToIndices(image, palette, { dither, ...transparent }),
                ];
                if (small.includes(name)) {calls.push((image) => ac.quantizeToIndices(image, 16, { ...o, dither }));}
                for (const call of calls) {
                    const expected = await call(rgba), actual = await call(bgra);
                    expect(actual.palette.toJSON(), label).toEqual(expected.palette.toJSON());
                    expect(compare(actual.indices, expected.indices), label).toBe(0);
                    expect(actual.transparentIndex, label).toBe(expected.transparentIndex);
                }
            }
        }
    }, timeLimit(120_000));

    it('maps BGRA to the RGBA result with R and B swapped', async () => {
        for (const [name, o, clustering] of clustered) {
            const { rgba, bgra } = images[name];
            const palette = clustering.getPalette(12);
            for (const dither of ditherSets) {
                const label = `${name} ${JSON.stringify(o)} ${JSON.stringify(dither)}`;
                const calls = [
                    (image) => ac.quantize(image, palette, { dither }),
                ];
                if (small.includes(name)) {calls.push((image) => ac.quantize(image, 16, { ...o, dither }));}
                for (const call of calls) {
                    const expected = await call(rgba), actual = await call(bgra);
                    expect(actual.format, label).toBe('bgra');
                    expect(actual.width, label).toBe(bgra.width);
                    expect(actual.height, label).toBe(bgra.height);
                    expect(compare(actual.data, toBgra(expected.data)), label).toBe(0);
                }
            }
        }
    }, timeLimit(120_000));

    it('takes the sliced path for BGRA with the same results', async () => {
        const { bgra } = images.synthetic;
        const controls = () => ({ signal: new AbortController().signal, onProgress: () => {} });
        for (const o of optionSets) {
            expect(plain(await ac.buildClustering(bgra, { ...o, ...controls() }))).toEqual(plain(await ac.buildClustering(bgra, o)));
            expect(plain(await ac.buildPalette(bgra, 16, { ...o, ...controls() }))).toEqual(plain(await ac.buildPalette(bgra, 16, o)));
            expect((await ac.quantize(bgra, 16, { ...o, dither: true, ...controls() })).data).toEqual((await ac.quantize(bgra, 16, { ...o, dither: true })).data);
            expect((await ac.quantizeToIndices(bgra, 16, { ...o, ...controls() })).indices).toEqual((await ac.quantizeToIndices(bgra, 16, o)).indices);
        }
    });

    it('reads a Uint8ClampedArray subarray as BGRA', async () => {
        const bytes = images.synthetic.bgra.data;
        const big = new Uint8ClampedArray(bytes.length + 16);
        big.set(bytes, 8);
        const view = new Uint8ClampedArray(big.buffer, 8, bytes.length);
        expect(plain(await ac.buildPalette({ data: view, format: 'bgra', width, height }, 16))).toEqual(plain(await ac.buildPalette({ data: new Uint8Array(bytes), format: 'bgra', width, height }, 16)));
    });

    it('handles empty and fully transparent BGRA images', async () => {
        expect((await ac.buildPalette({ data: new Uint8Array(0), format: 'bgra', width: 0, height: 0 }, 4)).size).toBe(0);
        const clear = { data: new Uint8Array([10, 20, 30, 0, 40, 50, 60, 0]), format: 'bgra', width: 2, height: 1 };
        expect((await ac.buildPalette(clear, 4)).size).toBe(0);
        await expect(ac.quantize(clear, new Uint8Array(0))).resolves.toBeTruthy();
        const visible = { data: new Uint8Array([10, 20, 30, 255]), format: 'bgra', width: 1, height: 1 };
        await expect(ac.quantize(visible, new Uint8Array(0))).rejects.toMatchObject({ code: 'invalid-argument', argument: 'palette' });
    });

    it('maps its own BGRA output back to itself', async () => {
        const { bgra } = images.synthetic;
        const palette = await ac.buildPalette(bgra, 8);
        const once = await ac.quantize(bgra, palette);
        const twice = await ac.quantize(once, palette);
        expect(twice.format).toBe('bgra');
        expect(twice.data).toEqual(once.data);
    });

});

describe('BGRA through the worker entry', () => {

    const worker = createWorker();
    afterAll(() => {worker.terminate(); dropIn.terminate();});

    it('quantizes and indexes BGRA as the main entry does', async () => {
        const { bgra } = images.synthetic;
        for (const dither of ditherSets) {
            for (const api of [worker, dropIn]) {
                const result = await api.quantize(bgra, 8, { dither });
                const expected = await ac.quantize(bgra, 8, { dither });
                expect(result.format, JSON.stringify(dither)).toBe('bgra');
                expect([result.width, result.height]).toEqual([width, height]);
                expect(compare(result.data, expected.data), JSON.stringify(dither)).toBe(0);
            }
        }
        const indexed = await worker.quantizeToIndices(bgra, 8, { transparent: true });
        const expected = await ac.quantizeToIndices(bgra, 8, { transparent: true });
        expect(compare(indexed.indices, expected.indices)).toBe(0);
        expect(indexed.transparentIndex).toBe(expected.transparentIndex);
    });

    it('builds a BGRA clustering and maps with a palette as the main entry does', async () => {
        const { bgra } = images.synthetic;
        expect(compare((await worker.buildClustering(bgra)).bytes, (await ac.buildClustering(bgra)).bytes)).toBe(0);
        const palette = await ac.buildPalette(bgra, 5);
        const result = await worker.quantize(bgra, palette);
        expect(result.format).toBe('bgra');
        expect(compare(result.data, (await ac.quantize(bgra, palette)).data)).toBe(0);
    });

    it('moves a BGRA image with transfer: true and gives the same result', async () => {
        const mover = createWorker({ transfer: true });
        try {
            const { bgra } = images.synthetic;
            const copy = { ...bgra, data: new Uint8Array(bgra.data) };
            const result = await mover.quantize(copy, 8);
            expect(copy.data.byteLength).toBe(0);
            expect(compare(result.data, (await ac.quantize(bgra, 8)).data)).toBe(0);
        } finally {
            mover.terminate();
        }
    });

});

describe('BGRA validation', () => {

    for (const [entry, api] of [['main', ac], ['worker', dropIn]]) {
        it(`reports bad BGRA images from the ${entry} entry`, async () => {
            await expect(api.buildPalette({ data: new Uint8Array(6), format: 'bgra', width: 1, height: 1 }, 2)).rejects.toMatchObject({
                message: "Invalid image data: length must be a multiple of 4 for 'bgra'.", code: 'invalid-argument', argument: 'image',
            });
            await expect(api.buildPalette({ data: new Uint8Array(8), format: 'argb', width: 2, height: 1 }, 2)).rejects.toMatchObject({
                message: "Invalid format: got 'argb'; it must be 'rgb', 'rgba', 'bgra', 'rgbx' or 'bgrx'. Cairo and node-canvas ARGB32 is BGRA in memory on little-endian machines, and premultiplied: pass it as 'bgra' with premultiplied: true (see Input in the API docs).", code: 'invalid-argument', argument: 'image',
            });
            await expect(api.quantize({ data: new Uint8Array(16), format: 'bgra' }, 2, { dither: true })).rejects.toMatchObject({
                code: 'invalid-argument', argument: 'image', message: expect.stringContaining('it has no width and height'),
            });
        });
    }

});

// The RGB bytes of an RGBA image, and the same pixels with a padding byte in `order` ('rgb' or 'bgr'), holding `fourth`
// (a byte value, or 'random').
const toRgb = (rgba) => rgba.filter((_, i) => i % 4 !== 3);
const toX = (rgba, order, fourth) => {
    const out = new Uint8Array(rgba.length);
    let seed = 12345;
    for (let i = 0; i < rgba.length; i += 4) {
        const [r, g, b] = [rgba[i], rgba[i + 1], rgba[i + 2]];
        out.set(order === 'bgr' ? [b, g, r] : [r, g, b], i);
        seed = (seed * 1103515245 + 12345) >>> 0;
        out[i + 3] = fourth === 'random' ? seed >>> 24 : fourth;
    }
    return out;
};
// An RGB image widened to 4 bytes in `order`, with 255 in the fourth byte: what an 'x' format's mapped output must be.
const widen = (rgb, order) => {
    const out = new Uint8Array(rgb.length / 3 * 4);
    for (let p = 0; p < rgb.length / 3; p++) {
        const [r, g, b] = [rgb[3 * p], rgb[3 * p + 1], rgb[3 * p + 2]];
        out.set(order === 'bgr' ? [b, g, r, 255] : [r, g, b, 255], 4 * p);
    }
    return out;
};

describe('rgbx and bgrx behave as the same pixels in RGB', () => {

    // [name, order, fourth]: every image with a zero padding byte in both orders, and the small ones with 255 and noise.
    const variants = [];
    for (const name of ['synthetic', 'opaque', 'kodak']) {
        for (const order of ['rgb', 'bgr']) {
            for (const fourth of name === 'kodak' ? [0] : [0, 255, 'random']) {variants.push([name, order, fourth]);}
        }
    }
    const rgbOf = (name) => ({ data: toRgb(images[name].rgba.data), format: 'rgb', width: images[name].rgba.width, height: images[name].rgba.height });
    const xOf = (name, order, fourth) => ({ data: toX(images[name].rgba.data, order, fourth), format: order + 'x', width: images[name].rgba.width, height: images[name].rgba.height });

    // these formats have no alpha, so `transparent` as an option throws (test/transparent-formats.test.js): the sets
    // that only differ by it are the same case here
    const withoutTransparent = {};
    for (const name of Object.keys(cases)) {
        withoutTransparent[name] = [...new Set(cases[name].map((set) => JSON.stringify(Object.fromEntries(Object.entries(set).filter(([key]) => key !== 'transparent')))))].map((text) => JSON.parse(text));
    }

    it('clusters, cuts, weighs and indexes x formats as rgb', async () => {
        for (const [name, order, fourth] of variants) {
            const rgb = rgbOf(name), x = xOf(name, order, fourth);
            for (const o of withoutTransparent[name]) {
                const label = `${name} ${order}x ${fourth} ${JSON.stringify(o)}`;
                const fromRgb = await ac.buildClustering(rgb, o), fromX = await ac.buildClustering(x, o);
                expect(compare(fromX.bytes, fromRgb.bytes), label).toBe(0);
                expect(fromX.getClusteringInfo(), label).toEqual(fromRgb.getClusteringInfo());
                expect(plain(fromX.getSwatches(16)), label).toEqual(plain(fromRgb.getSwatches(16)));
                const indexed = await ac.quantizeToIndices(x, fromX.getPalette(16));
                const expected = await ac.quantizeToIndices(rgb, fromRgb.getPalette(16));
                expect(indexed.transparentIndex, label).toBe(null);
                expect(indexed.palette.toJSON(), label).toEqual(expected.palette.toJSON());
                expect(compare(indexed.indices, expected.indices), label).toBe(0);
                if (small.includes(name)) {
                    expect(plain(await ac.buildPalette(x, 16, o)), label).toEqual(plain(await ac.buildPalette(rgb, 16, o)));
                    const oneShot = await ac.quantizeToIndices(x, 16, o);
                    expect(oneShot.transparentIndex, label).toBe(null);
                    expect(compare(oneShot.indices, (await ac.quantizeToIndices(rgb, 16, o)).indices), label).toBe(0);
                }
            }
        }
    }, timeLimit(300_000));

    it('maps x formats to the rgb result with 255 in the fourth byte', async () => {
        for (const [name, order, fourth] of variants) {
            const rgb = rgbOf(name), x = xOf(name, order, fourth);
            const clustering = await ac.buildClustering(rgb);
            const palette = clustering.getPalette(12);
            for (const dither of ditherSets) {
                const label = `${name} ${order}x ${fourth} ${JSON.stringify(dither)}`;
                const calls = [
                    (image) => ac.quantize(image, palette, { dither }),
                ];
                if (small.includes(name)) {calls.push((image) => ac.quantize(image, 16, { dither }));}
                for (const call of calls) {
                    const actual = await call(x), expected = await call(rgb);
                    expect(actual.format, label).toBe(order + 'x');
                    expect([actual.width, actual.height], label).toEqual([x.width, x.height]);
                    expect(compare(actual.data, widen(expected.data, order)), label).toBe(0);
                }
            }
        }
    }, timeLimit(300_000));

    it('maps a bgrx result back to itself when read as bgra', async () => {
        const x = xOf('synthetic', 'bgr', 0);
        const palette = await ac.buildPalette(x, 8);
        const once = await ac.quantize(x, palette, { dither: true });
        const again = await ac.quantize({ ...once, format: 'bgra' }, palette, { dither: true });
        expect(compare(again.data, once.data)).toBe(0);
    });

    it('gives the same bgrx results through the worker and the sliced path', async () => {
        const worker = createWorker();
        try {
            const x = xOf('synthetic', 'bgr', 0);
            const controls = { signal: new AbortController().signal, onProgress: () => {} };
            const main = await ac.quantize(x, 8, { dither: true });
            expect(compare((await worker.quantize(x, 8, { dither: true })).data, main.data)).toBe(0);
            expect(compare((await ac.quantize(x, 8, { dither: true, ...controls })).data, main.data)).toBe(0);
            expect(compare((await worker.buildClustering(x)).bytes, (await ac.buildClustering(x)).bytes)).toBe(0);
            const fromWorker = await worker.quantize(x, 8);
            expect(fromWorker.format).toBe('bgrx');
            expect(compare(fromWorker.data, (await ac.quantize(x, 8)).data)).toBe(0);
        } finally {
            worker.terminate();
        }
    });

});

describe('ImageData validation and image hints', () => {

    // An ImageData-like object, as skia-canvas and node-canvas make them: tagged ImageData, 8-bit clamped data.
    class FakeImageData {
        constructor(data, width, height, extra = {}) {Object.assign(this, { data, width, height }, extra);}
        get [Symbol.toStringTag]() {return 'ImageData';}
    }
    const entries = [['main', ac], ['worker', dropIn]];

    it('rejects an ImageData holding another colorType, naming the format to pass instead', async () => {
        for (const [entry, api] of entries) {
            const bgra = new FakeImageData(new Uint8ClampedArray(16), 2, 2, { colorType: 'bgra' });
            await expect(api.buildPalette(bgra, 2), entry).rejects.toMatchObject({ code: 'invalid-argument', argument: 'image',
                message: "Invalid image: this ImageData holds 'bgra' pixels, and an ImageData is read as 8-bit RGBA. Pass { data: imageData.data, format: 'bgra', width, height } instead." });
            // skia-canvas stores its canonical spellings ('RGBA8888', 'BGRA8888', 'RGB888x') as well as the short ones.
            for (const colorType of ['RGB888x', 'rgb'])  {
                await expect(api.buildPalette(new FakeImageData(new Uint8ClampedArray(16), 2, 2, { colorType }), 2), `${entry} ${colorType}`)
                    .rejects.toMatchObject({ message: expect.stringContaining("format: 'rgbx'") });
            }
            await expect(api.buildPalette(new FakeImageData(new Uint8ClampedArray(16), 2, 2, { colorType: 'BGRA8888' }), 2), entry)
                .rejects.toMatchObject({ message: expect.stringContaining("format: 'bgra'") });
            for (const colorType of ['RGBA8888', 'rgba8888', 'RGBA']) {
                await expect(api.buildPalette(new FakeImageData(new Uint8ClampedArray(16), 2, 2, { colorType }), 2), `${entry} ${colorType}`).resolves.toBeTruthy();
            }
            await expect(api.buildPalette(new FakeImageData(new Uint8ClampedArray(16), 2, 2, { colorType: 'gray8' }), 2), entry)
                .rejects.toMatchObject({ message: expect.stringContaining("Ask for colorType 'rgba'.") });
            await expect(api.buildPalette(new FakeImageData(new Uint8ClampedArray(16), 2, 2, { colorType: 'rgba' }), 2), entry).resolves.toBeTruthy();
        }
    });

    it('rejects an ImageData whose data does not hold width x height RGBA pixels', async () => {
        for (const [entry, api] of entries) {
            const a8 = new FakeImageData(new Uint8ClampedArray(4096), 64, 64);
            await expect(api.buildPalette(a8, 2), entry).rejects.toMatchObject({ code: 'invalid-argument', argument: 'image',
                message: "Invalid image: this ImageData's data has 4096 bytes, but 64 x 64 RGBA pixels need 16384." });
        }
    });

    it('still accepts a real node-canvas ImageData', async () => {
        const real = new ImageData(new Uint8ClampedArray(images.synthetic.rgba.data), width, height);
        for (const [entry, api] of entries) {expect((await api.buildPalette(real, 4)).size, entry).toBeGreaterThan(0);}
    });

    it('hints at the right format name', async () => {
        const tries = [
            ['BGRA', " Format names are lower case: 'bgra'."],
            ['RGBX', " Format names are lower case: 'rgbx'."],
            ['argb', "Cairo and node-canvas ARGB32 is BGRA in memory"],
            ['xrgb', "Cairo RGB24 (xRGB) is BGRX in memory on little-endian machines: pass 'bgrx'."],
            ['bgr', " 24-bit BGR isn't supported: widen each pixel to 4 bytes and pass 'bgrx'."],
        ];
        for (const [entry, api] of entries) {
            for (const [format, hint] of tries) {
                await expect(api.buildPalette({ data: new Uint8Array(12), format }, 2), `${entry} ${format}`).rejects.toMatchObject({
                    code: 'invalid-argument', argument: 'image', message: expect.stringContaining(`Invalid format: got '${format}'; it must be`),
                });
                await expect(api.buildPalette({ data: new Uint8Array(12), format }, 2), `${entry} ${format}`).rejects.toMatchObject({ message: expect.stringContaining(hint) });
            }
        }
    });

    it('names every format when data has no format, and explains a VideoFrame', async () => {
        await expect(ac.buildPalette({ data: new Uint8Array(8) }, 2)).rejects.toMatchObject({ message: expect.stringContaining("add format: 'rgba' (or another of 'rgb', 'rgba', 'bgra', 'rgbx' or 'bgrx') to use it as a RawImage") });
        const frame = { copyTo() {}, codedWidth: 2, displayWidth: 2, displayHeight: 2, close() {} };
        for (const [entry, api] of entries) {
            await expect(api.buildPalette(frame, 2), entry).rejects.toMatchObject({ message: expect.stringContaining("Got a VideoFrame: copy its pixels with frame.copyTo(buffer, { format: 'BGRA' }) and pass { data: buffer, format: 'bgra', width: frame.visibleRect.width, height: frame.visibleRect.height }") });
        }
    });

    it('words a detached buffer the same in both entries', async () => {
        const messages = [];
        for (const [, api] of entries) {
            const data = new Uint8Array(16);
            structuredClone(data.buffer, { transfer: [data.buffer] });
            messages.push(await api.buildPalette({ data, format: 'bgra', width: 2, height: 2 }, 2).catch((error) => error.message));
        }
        expect(messages[1]).toBe(messages[0]);
    });

});
