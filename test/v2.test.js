import { describe, it, expect } from 'vitest';
import { Clustering, Palette, buildClustering, buildPalette, quantize } from '../dist/index.mjs';
import { rgba, rgb } from './image.js';

// Bytes that are not a clustering are refused when they are wrapped, so these tests go through the constructor.
const method = async (name, bytes, ...args) => new Clustering(bytes)[name](...args);


// The weight of each colour in a cut, from the swatches (the weights alone used to be a function of their own).
const weightsOf = async (clustering, k) => (await new Clustering(clustering).getSwatches(k)).weights;

// A 48x48 RGBA gradient with many distinct colours.
const width = 48, height = 48;
const gradientBytes = new Uint8Array(width * height * 4);
for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
        const o = (y * width + x) * 4;
        gradientBytes[o] = Math.round(x / (width - 1) * 255);
        gradientBytes[o + 1] = Math.round(y / (height - 1) * 255);
        gradientBytes[o + 2] = (x * 5 + y * 3) % 256;
        gradientBytes[o + 3] = 255;
    }
}
const gradient = rgba(gradientBytes, width);

const colours = ({ bytes: palette }) => {
    const list = [];
    for (let i = 0; i < palette.length; i += 3) {list.push((palette[i] << 16) | (palette[i + 1] << 8) | palette[i + 2]);}
    return list;
};

// Pixels of one colour and alpha, repeated `count` times.
const pixels = (count, r, g, b, a) => Array.from({ length: count }, () => [r, g, b, a]).flat();

describe('clustering header', () => {

    // Reading 1.x and 2.x clusterings is covered by test/formats.test.js, with stored clusterings of each version.
    it('starts with the magic byte, version, header and record lengths, colour space and precision', async () => {
        expect(Array.from((await buildClustering(gradient)).bytes.subarray(0, 6))).toEqual([0xAC, 3, 22, 21, 0, 8]);
        expect(Array.from((await buildClustering(gradient, { colorSpace: 'oklab', precision: 6 })).bytes.subarray(0, 6))).toEqual([0xAC, 3, 22, 21, 1, 6]);
    });

    it('is always 4 or 7 more than a multiple of 9 bytes long, which no 1.x clustering is', async () => {
        for (let n = 1; n <= 12; n++) {
            const image = rgba(new Uint8Array(gradientBytes.subarray(0, n * 4 * 7)));
            expect([4, 7]).toContain((await buildClustering(image)).bytes.length % 9);
        }
        expect((await buildClustering(rgba(new Uint8Array(0), 0, 0))).bytes.length % 9).toBe(4);
    });

    it('reports clusterings from a newer format version as such', async () => {
        const newer = (await buildClustering(gradient)).bytes;
        newer[1] = 4;
        await expect(method('getPalette', newer, 4)).rejects.toThrow('format version 4 is newer');
        expect(newer.length % 9).toBe(7);
    });

    it('asks for an upgrade when a header field holds a value this version does not know', async () => {
        // A later release adds a colour space or weight unit by using a new value in an existing field.
        for (const index of [4, 6]) {
            const future = (await buildClustering(gradient)).bytes;
            future[index] = 2;
            await expect(method('getPalette', future, 4), `byte ${index}`).rejects.toMatchObject({ code: 'unsupported-version' });
            await expect(method('getClusteringInfo', future)).rejects.toMatchObject({ code: 'unsupported-version' });
            await expect(weightsOf(future, 4)).rejects.toMatchObject({ code: 'unsupported-version' });
        }
        // A damaged length is still just an invalid clustering.
        const damaged = (await buildClustering(gradient)).bytes;
        damaged[3] = 5;
        await expect(method('getPalette', damaged, 4)).rejects.toMatchObject({ code: 'invalid-clustering' });
    });

    it('reads records longer than it knows, ignoring the extra fields', async () => {
        const built = await buildClustering(gradient);
        const merges = built.maxColors - 1;
        const clustering = built.bytes;
        // The same clustering with 9 unknown bytes after each record (keeping the length 7 more than a multiple of 9).
        const header = clustering[2];
        const extended = new Uint8Array(header + 3 + 30 * merges + (7 - (header + 3 + 30 * merges) % 9 + 9) % 9);
        extended.set(clustering.subarray(0, header + 3));
        extended[3] = 30;
        extended.fill(0, 17, 21);   // no checksum: these bytes aren't the ones it was computed over (read unchecked, like 3.0.0-beta.1's)
        for (let i = 0; i < merges; i++) {extended.set(clustering.subarray(header + 3 + 21 * i, header + 24 + 21 * i), header + 3 + 30 * i);}
        for (const k of [1, 5, 40]) {
            expect(new Clustering(extended).getPalette(k).bytes).toEqual(built.getPalette(k).bytes);
            expect(await weightsOf(extended, k)).toEqual(await weightsOf(clustering, k));
        }
        expect(new Clustering(extended).getClusteringInfo().mse).toEqual(built.getClusteringInfo().mse);
    });

    it('rejects things that are not clusterings', async () => {
        await expect(method('getPalette', new Uint8Array(5), 4)).rejects.toThrow('Invalid clustering');
        const wrongMagic = (await buildClustering(gradient)).bytes;
        wrongMagic[0] = 0;
        await expect(method('getPalette', wrongMagic, 4)).rejects.toThrow('Invalid clustering');
    });

});

describe('split-order palettes', () => {

    it('start with the root colour and grow by refining one entry and appending one', async () => {
        const clustering = await buildClustering(gradient);
        let previous = colours(clustering.getPalette(1));
        expect(previous).toHaveLength(1);
        for (let k = 2; k <= 64; k++) {
            const palette = colours(clustering.getPalette(k));
            expect(palette).toHaveLength(k);
            const changed = previous.filter((c, i) => palette[i] !== c).length;
            expect(changed).toBeLessThanOrEqual(1);
            previous = palette;
        }
    });

    it('keep the dominant colour first', async () => {
        // 300 red, 100 green and 50 blue pixels: red is the heaviest branch at every cut.
        const image = rgba(new Uint8Array([...pixels(300, 220, 30, 30, 255), ...pixels(100, 30, 200, 30, 255), ...pixels(50, 30, 30, 220, 255)]));
        for (const k of [1, 2, 3]) {
            const [r, g, b] = (await buildPalette(image, k)).bytes;
            expect(r).toBeGreaterThan(g);
            expect(r).toBeGreaterThan(b);
        }
        expect(Array.from((await buildPalette(image, 3)).bytes)).toEqual([220, 30, 30, 30, 200, 30, 30, 30, 220]);
    });

    it('map pixels the same whatever order a palette is given in', async () => {
        const palette = await buildPalette(gradient, 24);
        const reversed = new Uint8Array(colours(palette).reverse().flatMap((c) => [c >> 16, (c >> 8) & 255, c & 255]));
        expect(await quantize(gradient, reversed)).toEqual(await quantize(gradient, palette));
    });

});

describe('a palette from a clustering maps in the clustering\'s colour space', () => {

    it('carries the space the clustering was made in', async () => {
        const clustering = await buildClustering(gradient, { colorSpace: 'oklab' });
        const palette = clustering.getPalette(16);
        expect(palette.colorSpace).toBe('oklab');
        expect(await quantize(gradient, palette)).toEqual(await quantize(gradient, 16, { colorSpace: 'oklab' }));
    });

    it('can be given another space with new Palette', async () => {
        const clustering = await buildClustering(gradient, { colorSpace: 'oklab' });
        const palette = clustering.getPalette(16);
        const inRgb = await quantize(gradient, new Palette(palette, 'rgb'));
        expect(inRgb).toEqual(await quantize(gradient, palette.bytes));
        expect(inRgb.data).not.toEqual((await quantize(gradient, palette)).data);
    });

});

describe('alpha weighting', () => {

    it('ignores fully transparent pixels', async () => {
        const image = rgba(new Uint8Array([...pixels(20, 200, 0, 0, 255), ...pixels(80, 0, 0, 0, 0)]));
        expect(Array.from((await buildPalette(image, 4)).bytes)).toEqual([200, 0, 0]);
        expect(colours(await buildPalette(image, 4, { alpha: 'ignore' }))).toHaveLength(2);
    });

    it('clusters an image with transparent holes exactly like its visible pixels alone', async () => {
        const holes = new Uint8Array(gradientBytes);
        const visible = [];
        for (let i = 0; i < holes.length; i += 4) {
            if ((i >> 2) % 5 === 0) {holes[i + 3] = 0;} else {visible.push(...holes.subarray(i, i + 4));}
        }
        expect((await buildClustering(rgba(holes))).bytes).toEqual((await buildClustering(rgba(new Uint8Array(visible)))).bytes);
    });

    it('gives an empty palette for a fully transparent image', async () => {
        const image = rgba(new Uint8Array(pixels(16, 10, 20, 30, 0)));
        expect((await buildClustering(image)).bytes.length).toBe(22);
        expect((await buildPalette(image, 4)).size).toBe(0);
        const { data: result } = await quantize(image, 4);
        expect(result.length).toBe(image.data.length);
        for (let i = 3; i < result.length; i += 4) {expect(result[i]).toBe(0);}
    });

    it('counts semi-transparent pixels in proportion to their opacity', async () => {
        // As many faint blue pixels as opaque red ones: weighted, the single colour leans to red.
        const image = rgba(new Uint8Array([...pixels(50, 240, 0, 0, 255), ...pixels(50, 0, 0, 240, 25)]));
        const [wr, , wb] = (await buildPalette(image, 1)).bytes;
        const [ir, , ib] = (await buildPalette(image, 1, { alpha: 'ignore' })).bytes;
        expect(wr).toBeGreaterThan(wb);
        expect(Math.abs(ir - ib)).toBeLessThanOrEqual(1);
    });

    it('leaves opaque images exactly as with alpha ignored', async () => {
        expect((await buildClustering(gradient)).bytes).toEqual((await buildClustering(gradient, { alpha: 'ignore' })).bytes);
    });

    it('does not apply to rgb data', async () => {
        const image = rgb(new Uint8Array([10, 20, 30, 10, 20, 30, 200, 100, 0]));
        expect((await buildClustering(image)).bytes).toEqual((await buildClustering(image, { alpha: 'ignore' })).bytes);
    });

    it('preserves alpha when quantizing', async () => {
        const image = new Uint8Array(gradientBytes);
        for (let i = 3; i < image.length; i += 4) {image[i] = (i * 7) % 256;}
        const { data: result } = await quantize(rgba(image, width), 8);
        for (let i = 3; i < image.length; i += 4) {expect(result[i]).toBe(image[i]);}
    });

    it('rejects unknown modes', async () => {
        await expect(buildClustering(gradient, { alpha: 'premultiply' })).rejects.toThrow('Invalid alpha');
        await expect(quantize(gradient, new Uint8Array([0, 0, 0]), { alpha: 'weight' })).rejects.toThrow("Invalid option 'alpha'");
    });

});
