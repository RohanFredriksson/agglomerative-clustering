import { describe, it, expect } from 'vitest';
import { Clustering, Palette, buildClustering, buildPalette, quantize, quantizeToIndices } from '../dist/index.mjs';
import { rgba } from './image.js';

const width = 48, height = 32;

// A colourful RGBA image with every kind of alpha: opaque, partial and fully transparent pixels.
const pixels = new Uint8Array(width * height * 4);
for (let p = 0; p < width * height; p++) {
    const x = p % width, y = Math.floor(p / width);
    pixels.set([x * 5, y * 8, (x * y) & 255, x % 7 === 0 ? 0 : x % 5 === 0 ? 128 : 255], p * 4);
}
const opaquePixels = pixels.map((value, i) => i % 4 === 3 ? 255 : value);
const image = rgba(pixels, width);
const opaque = rgba(opaquePixels, width);
const json = (palette) => palette.toJSON();

// Rebuilds the mapped pixels from the entries and indices, copying alpha from `source`, to compare with quantize.
function expand({ entries, indices }, source) {
    const out = new Uint8Array(source.length);
    for (let p = 0; p < indices.length; p++) {
        out.set(entries.subarray(indices[p] * 3, indices[p] * 3 + 3), p * 4);
        out[p * 4 + 3] = source[p * 4 + 3];
    }
    return out;
}

describe('indexed output matches the mapped image', () => {

    const cases = [
        ['defaults', {}],
        ['oklab', { colorSpace: 'oklab' }],
        ['dithered', { dither: true }],
        ['oklab, half dither', { colorSpace: 'oklab', dither: 0.5 }],
    ];

    it.each(cases)('quantizeToIndices with a count, %s', async (_, options) => {
        for (const k of [1, 2, 16, 200]) {
            const result = await quantizeToIndices(image, k, options);
            const clusterOptions = options.colorSpace ? { colorSpace: options.colorSpace } : {};
            expect(json(result.palette)).toEqual(json(await buildPalette(image, k, clusterOptions)));
            expect(expand(result, pixels)).toEqual((await quantize(image, k, options)).data);
            expect(result.indices.length).toBe(width * height);
            expect(result.transparentIndex).toBeNull();
        }
    });

    it.each(cases.filter(([, options]) => !options.colorSpace))('quantizeToIndices with a palette, %s', async (_, options) => {
        for (const palette of [await buildPalette(opaque, 40), await buildPalette(opaque, 24, { colorSpace: 'oklab' })]) {
            const result = await quantizeToIndices(image, palette, options);
            expect(json(result.palette)).toEqual(json(palette));
            expect(expand(result, pixels)).toEqual((await quantize(image, palette, options)).data);
        }
    });

    it('works on rgb data', async () => {
        const rgb = new Uint8Array(width * height * 3);
        for (let p = 0; p < width * height; p++) {rgb.set(opaquePixels.subarray(p * 4, p * 4 + 3), p * 3);}
        const result = await quantizeToIndices({ data: rgb, format: 'rgb', width, height }, 8);
        expect(json(result.palette)).toEqual(json(await buildPalette(opaque, 8)));
        expect(result.indices).toEqual((await quantizeToIndices(opaque, 8)).indices);
    });

});

describe('index types', () => {

    const palette = (n) => {
        const colours = new Uint8Array(n * 3);
        for (let i = 0; i < n; i++) {colours.set([i & 255, (i >> 8) & 255, (i * 37) & 255], i * 3);}
        return colours;
    };

    it('are Uint8Array up to 256 entries, Uint16Array up to 65536, Uint32Array above', async () => {
        expect((await quantizeToIndices(opaque, palette(256))).indices).toBeInstanceOf(Uint8Array);
        const medium = await quantizeToIndices(opaque, palette(257));
        expect(medium.indices).toBeInstanceOf(Uint16Array);
        expect(expand(medium, opaquePixels)).toEqual((await quantize(opaque, palette(257))).data);
        const large = await quantizeToIndices(opaque, palette(65537));
        expect(large.indices).toBeInstanceOf(Uint32Array);
        expect([(await quantizeToIndices(opaque, palette(256))).indexBits, medium.indexBits, large.indexBits]).toEqual([8, 16, 32]);
        expect(expand(large, opaquePixels)).toEqual((await quantize(opaque, palette(65537))).data);
    });

    it('keep a palette you give as given, repeated colours included', async () => {
        const repeated = [0, 0, 0, 255, 255, 255, 0, 0, 0];
        const result = await quantizeToIndices(opaque, repeated);
        expect(Array.from(result.entries)).toEqual(repeated);
        expect(result.palette.size).toBe(3);
        expect(Array.from(result.indices).every((i) => i === 0 || i === 1)).toBe(true);
    });

});

describe('transparent', () => {

    it('maps every pixel to its nearest colour by default, whatever its alpha', async () => {
        const result = await quantizeToIndices(image, 8);
        expect(result.transparentIndex).toBeNull();
        expect(result.entries.length).toBe(24);
    });

    it('gives pixels with alpha below 128 an extra entry after the palette when true', async () => {
        // k counts the entry: 7 colours and the transparent one make the 8 asked for
        const result = await quantizeToIndices(image, 8, { transparent: true });
        expect(result.transparentIndex).toBe(7);
        expect(result.entries.length).toBe(8 * 3);
        expect(result.palette.size).toBe(7);
        expect(Array.from(result.entries.subarray(21))).toEqual([0, 0, 0]);
        const mapped = await quantizeToIndices(image, result.palette);
        for (let p = 0; p < width * height; p++) {
            expect(result.indices[p]).toBe(pixels[p * 4 + 3] < 128 ? 7 : mapped.indices[p]);
        }
    });

    it('takes the cutoff from a number: pixels below it are transparent, the rest opaque', async () => {
        const countTransparent = async (transparent) => {
            const result = await quantizeToIndices(image, 8, { transparent });
            return Array.from(result.indices).filter((index) => index === result.transparentIndex).length;
        };
        const expected = (below) => { let n = 0; for (let p = 0; p < width * height; p++) {n += pixels[p * 4 + 3] < below;} return n; };
        expect(await countTransparent(1)).toBe(expected(1));
        expect(await countTransparent(128)).toBe(expected(128));
        expect(await countTransparent(129)).toBe(expected(129));
        expect(expected(129)).toBeGreaterThan(expected(128));
        expect(await countTransparent(true)).toBe(expected(128));
    });

    it('leaves pixels below the cutoff out of the palette, and counts the rest whole', async () => {
        const result = await quantizeToIndices(image, 8, { transparent: true });
        const visible = [];
        for (let p = 0; p < width * height; p++) {
            if (pixels[p * 4 + 3] >= 128) {visible.push(pixels[p * 4], pixels[p * 4 + 1], pixels[p * 4 + 2], 255);}
        }
        expect(json(result.palette)).toEqual(json(await buildPalette(rgba(Uint8Array.from(visible)), 7)));
        // and `transparent` is a clustering option too, so the palette is the same from every function that takes it
        expect(json(result.palette)).toEqual(json(await buildPalette(image, 7, { transparent: true })));
        const clustering = await buildClustering(image, { transparent: true });
        expect(json(result.palette)).toEqual(json(clustering.getPalette(7)));
        expect(json(clustering.getSwatches(7).palette)).toEqual(json(result.palette));
        // From a stored clustering: cut k - 1 and pass the cutoff it was made with.
        const { transparent } = clustering.getClusteringInfo();
        const again = await quantizeToIndices(image, clustering.getPalette(7), { transparent });
        expect([again.entries, again.indices, again.transparentIndex]).toEqual([result.entries, result.indices, result.transparentIndex]);
    });

    it('counts the transparent entry in k, so a GIF or palette PNG can ask for 256', async () => {
        const photo = new Uint8Array(64 * 64 * 4);
        for (let p = 0; p < 64 * 64; p++) {photo.set([(p * 7) & 255, (p * 13) & 255, (p * 29) & 255, p % 5 === 0 ? 0 : 255], p * 4);}
        for (const k of [255, 256]) {
            const result = await quantizeToIndices(rgba(photo, 64), k, { transparent: true });
            expect(result.entries.length / 3, `k=${k}`).toBe(k);
            expect(result.indexBits).toBe(8);
            expect(result.transparentIndex).toBe(k - 1);
        }
        // at least one colour is always kept, so k = 1 still has something to show
        const one = await quantizeToIndices(rgba(photo, 64), 1, { transparent: true });
        expect(one.entries.length / 3).toBe(2);
        expect(one.transparentIndex).toBe(1);
    });

    it('does not depend on the colours of pixels below the cutoff, with or without dithering', async () => {
        const scrambled = pixels.slice();
        for (let p = 0; p < width * height; p++) {
            if (pixels[p * 4 + 3] < 128) {scrambled.set([(p * 37) & 255, (p * 91) & 255, (p * 13) & 255], p * 4);}
        }
        for (const options of [{}, { dither: true }, { colorSpace: 'oklab', dither: 0.5 }]) {
            const a = await quantizeToIndices(rgba(scrambled, width), 8, { transparent: true, ...options });
            const b = await quantizeToIndices(image, 8, { transparent: true, ...options });
            expect([a.entries, a.indices]).toEqual([b.entries, b.indices]);
        }
    });

    it('needs a wider index type when the extra entry makes 257', async () => {
        const result = await quantizeToIndices(image, await buildPalette(opaque, 256), { transparent: true });
        expect(result.entries.length).toBe(257 * 3);
        expect(result.palette.size).toBe(256);
        expect(result.indices).toBeInstanceOf(Uint16Array);
        expect(result.transparentIndex).toBe(256);
    });

    it('adds no entry when no pixel is below the cutoff, or for rgb data', async () => {
        const result = await quantizeToIndices(opaque, 8, { transparent: true });
        expect(result.transparentIndex).toBeNull();
        expect(json(result.palette)).toEqual(json(await buildPalette(opaque, 8)));
        const rgb = { data: new Uint8Array(12).fill(9), format: 'rgb', width: 4, height: 1 };
        expect((await quantizeToIndices(rgb, 4)).transparentIndex).toBeNull();
        expect((await quantizeToIndices(image, 8, { transparent: 1 })).transparentIndex).toBe(7);
    });

});

describe('edge cases and options', () => {

    it('an empty image gives no entries and no indices', async () => {
        for (const options of [{}, { transparent: true }, { dither: true }]) {
            const result = await quantizeToIndices(rgba(new Uint8Array(0), 0, 0), 4, options);
            expect(result.entries.length).toBe(0);
            expect(result.palette.size).toBe(0);
            expect(result.indices.length).toBe(0);
            expect(result.transparentIndex).toBeNull();
        }
    });

    it('an image with no visible pixels maps to a single black entry, as quantize does', async () => {
        const result = await quantizeToIndices(rgba(new Uint8Array(16)), 4);
        expect(Array.from(result.entries)).toEqual([0, 0, 0]);
        expect(Array.from(result.indices)).toEqual([0, 0, 0, 0]);
    });

    it('with transparent, an image with no visible pixels has just the transparent entry', async () => {
        const hidden = rgba(new Uint8Array(16), 2);
        for (const options of [{}, { dither: true }, { colorSpace: 'oklab' }]) {
            const slotted = await quantizeToIndices(hidden, 4, { transparent: true, ...options });
            expect(Array.from(slotted.entries)).toEqual([0, 0, 0]);
            expect(slotted.palette.size).toBe(0);
            expect(slotted.transparentIndex).toBe(0);
            expect(Array.from(slotted.indices)).toEqual([0, 0, 0, 0]);
        }
        const fromClustering = await quantizeToIndices(hidden, (await buildClustering(hidden)).getPalette(3), { transparent: true });
        expect([Array.from(fromClustering.entries), fromClustering.transparentIndex]).toEqual([[0, 0, 0], 0]);
        // The same for BGRA, whose alpha is in the same byte.
        const hiddenBgra = await quantizeToIndices({ data: new Uint8Array(16), format: 'bgra', width: 2, height: 2 }, 4, { transparent: true });
        expect([Array.from(hiddenBgra.entries), hiddenBgra.transparentIndex, Array.from(hiddenBgra.indices)]).toEqual([[0, 0, 0], 0, [0, 0, 0, 0]]);
    });

    it('rejects an empty user palette when there are visible pixels to map', async () => {
        const visible = rgba(new Uint8Array([10, 20, 30, 255, 0, 0, 0, 0]));
        await expect(quantizeToIndices(visible, new Uint8Array(0), { transparent: true })).rejects.toMatchObject({ code: 'invalid-argument', argument: 'palette' });
        // Pixels below the cutoff need no colour, so an image of only those maps to an empty palette.
        const hidden = rgba(new Uint8Array([10, 20, 30, 100, 0, 0, 0, 0]));
        const result = await quantizeToIndices(hidden, new Palette([]), { transparent: true });
        expect(result.transparentIndex).toBe(0);
        expect(Array.from(result.indices)).toEqual([0, 0]);
    });

    it('copies width and height from ImageData and RawImage', async () => {
        const fromImageData = await quantizeToIndices(new ImageData(new Uint8ClampedArray(pixels), width, height), 4);
        expect([fromImageData.width, fromImageData.height]).toEqual([width, height]);
        const fromRaw = await quantizeToIndices(image, 4, { dither: true });
        expect([fromRaw.width, fromRaw.height]).toEqual([width, height]);
    });

    it('validates transparent, and only the calls that cluster or index accept it', async () => {
        for (const bad of [0, 256, -1, 1.5, '128', null, NaN]) {
            await expect(quantizeToIndices(image, 4, { transparent: bad })).rejects.toThrow('Invalid transparent');
        }
        // it is a clustering option too, so the calls that cluster take it, but quantize with a palette does not
        for (const bad of [0, 256, '128']) {await expect(buildPalette(image, 4, { transparent: bad })).rejects.toThrow('Invalid transparent');}
        await buildPalette(image, 4, { transparent: 200 });
        await quantize(image, 4, { transparent: true });
        await expect(quantize(image, new Uint8Array(3), { transparent: true })).rejects.toThrow("Invalid option 'transparent'");
        await expect(quantizeToIndices(image, new Uint8Array([0, 0]))).rejects.toThrow('Invalid palette');
        expect(() => new Clustering(new Uint8Array(5))).toThrow('Invalid clustering');
    });

});

describe('what k means', () => {
    // One rule in every function: k is the most entries in what you get back.
    const spriteBytes = new Uint8Array(500 * 4);
    for (let p = 0; p < 500; p++) {spriteBytes.set([(p * 7) & 255, (p * 13) & 255, (p * 29) & 255, p % 5 === 0 ? 0 : 255], p * 4);}
    const sprite = rgba(spriteBytes, 25);

    it('is the most entries returned, by every function that takes it, with and without transparent', async () => {
        const clustering = await buildClustering(sprite, { transparent: true });
        for (const k of [1, 2, 8, 64, 256]) {
            for (const options of [{}, { transparent: true }]) {
                const entries = [
                    (await buildPalette(sprite, k, options)).size,
                    (await buildClustering(sprite, options)).getSwatches(k).palette.size,
                    (await quantizeToIndices(sprite, k, options)).entries.length / 3,
                ];
                // k = 1 with a transparent entry keeps one colour, so it is the one case of k + 1
                const limit = k === 1 && options.transparent ? 2 : k;
                for (const n of entries) {expect(n, `k=${k} ${JSON.stringify(options)}`).toBeLessThanOrEqual(limit);}
            }
            expect(clustering.getPalette(k).size).toBeLessThanOrEqual(k);
        }
    });

    it('counts the transparent entry in indexed output, so the colours there are one fewer than a flat palette of the same k', async () => {
        const flat = await buildPalette(sprite, 8, { transparent: true });
        const indexed = await quantizeToIndices(sprite, 8, { transparent: true });
        expect(flat.size).toBe(8);                            // a flat palette's entries are all colours
        expect(indexed.entries.length / 3).toBe(8);           // 7 colours + the transparent entry
        expect(json(indexed.palette)).toEqual(json(await buildPalette(sprite, 7, { transparent: true })));
    });
});
