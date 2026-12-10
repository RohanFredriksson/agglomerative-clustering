// Golden outputs: SHA-256 hashes of clusterings, palettes and quantized images, stored in test/golden.json.
// Speed changes are meant to leave every output byte-identical; this test enforces it. When a change is meant to
// alter output, regenerate the file and say so in the commit:
//
//   UPDATE_GOLDEN=1 npx vitest run test/golden.test.js
//
// Images are synthetic (generated in code, no fonts or canvas drawing, so identical on every machine) plus two
// Kodak photos, which are downloaded on first use like the visual tests.

import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { createHash } from 'crypto';
import { readFileSync, writeFileSync, existsSync } from 'fs';
import { resolve, dirname } from 'path';
import { fileURLToPath } from 'url';
import { init, buildClustering, quantize, quantizeToIndices, chooseFrom, Palette } from '../dist/index.mjs';
import { KODAK_IMAGES, ensureImage, getImageRgba } from '../fixtures/kodak.js';
import { timeLimit } from './timeout.js';

const __dirname = dirname(fileURLToPath(import.meta.url));
const GOLDEN_PATH = resolve(__dirname, 'golden.json');
const update = Boolean(process.env.UPDATE_GOLDEN);
const golden = existsSync(GOLDEN_PATH) ? JSON.parse(readFileSync(GOLDEN_PATH, 'utf8')) : {};
const actual = {};

// A clustering or palette is hashed by its bytes, a mapped image by its data.
const bytesOf = (value) => value instanceof Uint8Array ? value : value.bytes ?? value.data;
const hash = (value) => createHash('sha256').update(bytesOf(value)).digest('hex').slice(0, 16);

function fromPixels(width, height, fill) {
    const rgba = new Uint8Array(width * height * 4);
    for (let y = 0; y < height; y++) {
        for (let x = 0; x < width; x++) {rgba.set(fill(x, y), (y * width + x) * 4);}
    }
    return { rgba, width, height };
}

function hsv(h, s, v) {
    const i = Math.floor(h * 6), f = h * 6 - i;
    const p = v * (1 - s), q = v * (1 - f * s), t = v * (1 - (1 - f) * s);
    const [r, g, b] = [[v, t, p], [q, v, p], [p, v, t], [p, q, v], [t, p, v], [v, p, q]][i % 6];
    return [Math.round(r * 255), Math.round(g * 255), Math.round(b * 255)];
}

function noise(side) {
    let s = 0xdeadbeef;
    return fromPixels(side, side, () => {
        const next = () => (s = (Math.imul(s, 1664525) + 1013904223) >>> 0) >>> 24;
        return [next(), next(), next(), 255];
    });
}

const synthetic = {
    'gradient-hsv': () => fromPixels(384, 256, (x, y) => [...hsv(x / 384, 0.85, 0.15 + 0.85 * (1 - y / 256)), 255]),
    'gradient-rgb': () => fromPixels(384, 256, (x, y) => [Math.round(x / 383 * 255), Math.round(y / 255 * 255), 96, 255]),
    'noise': () => noise(256),
    // Every alpha from 0 to 255, so partial weights, skipped pixels and preserved alpha are all covered.
    'alpha': () => fromPixels(256, 128, (x, y) => [...hsv(y / 128, 0.7, 0.9), x]),
    // Only fully opaque or fully transparent pixels: must cluster exactly like the visible pixels alone.
    'binary-alpha': () => fromPixels(256, 128, (x, y) => [x, y * 2, (x * y) & 255, (x + y) % 3 ? 255 : 0]),
};

const kodak = [KODAK_IMAGES[4], KODAK_IMAGES[22]];

const images = {};

beforeAll(async () => {
    await init();
    const withImage = ({ rgba, width, height }) => ({ rgba, width, height, image: { data: rgba, format: 'rgba', width, height } });
    for (const [name, make] of Object.entries(synthetic)) {images[name] = withImage(make());}
    for (const image of kodak) {images[image.name] = withImage(await getImageRgba(await ensureImage(image)));}
}, timeLimit(120_000));

afterAll(() => {
    if (update) {writeFileSync(GOLDEN_PATH, JSON.stringify(actual, null, 2) + '\n');}
});

function check(key, bytes) {
    actual[key] = hash(bytes);
    if (!update) {expect(actual[key], `${key} changed; if intended, run with UPDATE_GOLDEN=1`).toBe(golden[key]);}
}

describe.each([...Object.keys(synthetic), ...kodak.map((image) => image.name)])('%s', (name) => {

    it('clusterings and palettes', async () => {
        const { image } = images[name];
        for (const [label, options] of [['rgb', {}], ['oklab', { colorSpace: 'oklab' }], ['rgb-p6', { precision: 6 }], ['oklab-p5', { colorSpace: 'oklab', precision: 5 }], ['ignore-alpha', { alpha: 'ignore' }]]) {
            const clustering = await buildClustering(image, options);
            check(`${name}/clustering/${label}`, clustering);
            for (const k of [16, 256]) {check(`${name}/palette/${label}/${k}`, clustering.getPalette(k));}
        }
        // chooseFrom on the RGB clustering, from a seeded 200-entry chart (the generator of test/recipes.test.js).
        let seed = 11;
        const chart = new Uint8Array(200 * 3).map(() => (seed = (seed * 16807) % 2147483647) % 256);
        const clustering = await buildClustering(image);
        for (const space of ['rgb', 'oklab']) {
            const { indices, palette } = await chooseFrom(clustering, chart, 12, { colorSpace: space });
            check(`${name}/chooseFrom/${space}/12`, new Uint8Array([...new Uint8Array(Uint16Array.from(indices).buffer), ...palette.bytes]));
        }
    }, timeLimit(60_000));

    it('quantized images', async () => {
        const { image } = images[name];
        check(`${name}/quantize/rgb/16`, await quantize(image, 16));
        check(`${name}/quantize/oklab/64`, await quantize(image, 64, { colorSpace: 'oklab' }));
        check(`${name}/quantize/rgb/16/dither`, await quantize(image, 16, { dither: true }));
        check(`${name}/quantize/oklab/64/dither-0.5`, await quantize(image, 64, { colorSpace: 'oklab', dither: 0.5 }));
        check(`${name}/quantize/rgb/16/dither-atkinson`, await quantize(image, 16, { dither: 'atkinson' }));
        check(`${name}/quantize/rgb/16/dither-ordered`, await quantize(image, 16, { dither: 'ordered' }));
        check(`${name}/quantize/oklab/64/dither-ordered-0.5`, await quantize(image, 64, { colorSpace: 'oklab', dither: { method: 'ordered', strength: 0.5 } }));
        check(`${name}/quantize/rgb/16/dither-ordered-steps4`, await quantize(image, 16, { dither: { method: 'ordered', steps: 4 } }));
        check(`${name}/quantize/rgb/16/dither-ordered-steps64`, await quantize(image, 16, { dither: { method: 'ordered', steps: 64 } }));
        check(`${name}/quantize/rgb/2/dither-ordered`, await quantize(image, 2, { dither: 'ordered' }));
        // Above 256 colours, mapping uses the k-d tree instead of the cell index.
        const large = (await buildClustering(image)).getPalette(400);
        check(`${name}/map/rgb/400`, await quantize(image, large));
        check(`${name}/map/oklab/400`, await quantize(image, new Palette(large, 'oklab')));
        // Ordered dithering searches small RGB palettes (up to 96 colours) its own way; 96 pins that scan at its limit, and
        // the others the other two paths, the cell index (here 400 colours) and, above 1024 colours, the k-d tree.
        check(`${name}/quantize/rgb/96/dither-ordered`, await quantize(image, 96, { dither: 'ordered' }));
        check(`${name}/map/rgb/400/dither-ordered`, await quantize(image, large, { dither: 'ordered' }));
        const huge = (await buildClustering(image)).getPalette(1100);
        check(`${name}/map/rgb/1100/dither-ordered`, await quantize(image, huge, { dither: 'ordered' }));
        const indexed = (result) => new Uint8Array([...result.entries, ...new Uint8Array(result.indices.buffer), (result.transparentIndex ?? -1) & 255]);
        // Floyd-Steinberg and Atkinson search RGB palettes of at most 8 colours their own way (4.3.3); these were recorded
        // before that, so they pin it to the index's answers: black and white, four greys, the seven e-ink inks, and 8
        // extracted colours (with the transparent entry, so 7 of them plus one).
        const fixed = { bw: [0, 0, 0, 255, 255, 255], greys: [0, 0, 0, 85, 85, 85, 170, 170, 170, 255, 255, 255],
            eink: [0, 0, 0, 255, 255, 255, 0, 255, 0, 0, 0, 255, 255, 0, 0, 255, 255, 0, 255, 128, 0] };
        for (const [palette, colours] of Object.entries(fixed)) {
            for (const method of ['floyd-steinberg', 'atkinson']) {
                check(`${name}/map/rgb/${palette}/dither-${method}`, await quantize(image, colours, { dither: method }));
            }
        }
        check(`${name}/quantize/rgb/8/dither-atkinson-0.5`, await quantize(image, 8, { dither: { method: 'atkinson', strength: 0.5 } }));
        check(`${name}/indices/rgb/8/dither/transparent`, indexed(await quantizeToIndices(image, 8, { dither: true, transparent: true })));
        check(`${name}/indices/rgb/16/dither/transparent`, indexed(await quantizeToIndices(image, 16, { dither: true, transparent: true })));
        check(`${name}/indices/rgb/16/dither-ordered/transparent`, indexed(await quantizeToIndices(image, 16, { dither: 'ordered', transparent: true })));
        check(`${name}/indices/oklab/16/dither-atkinson`, indexed(await quantizeToIndices(image, 16, { colorSpace: 'oklab', dither: 'atkinson' })));
        check(`${name}/indices/oklab/400`, indexed(await quantizeToIndices(image, new Palette(large, 'oklab'))));
    }, timeLimit(60_000));

});

// Premultiplied copies (the colours multiplied by alpha, round(c * a / 255)) of the synthetic translucent image and of a Kodak photo
// given an alpha gradient of x % 256 (every alpha value): read with `premultiplied: true`, mapped output premultiplied again.
describe.each(['alpha', kodak[1].name])('%s premultiplied', (name) => {

    it('clusterings, palettes and quantized images', async () => {
        const { rgba, width, height } = images[name];
        const data = new Uint8Array(rgba.length);
        for (let i = 0; i < rgba.length; i += 4) {
            const a = name === 'alpha' ? rgba[i + 3] : (i / 4 % width) % 256;
            data[i + 3] = a;
            for (let k = 0; k < 3; k++) {data[i + k] = Math.round(rgba[i + k] * a / 255);}
        }
        const image = { data, format: 'rgba', width, height, premultiplied: true };
        const clustering = await buildClustering(image);
        check(`${name}/premultiplied/clustering`, clustering);
        check(`${name}/premultiplied/palette/16`, clustering.getPalette(16));
        check(`${name}/premultiplied/quantize/16`, (await quantize(image, 16)).data);
        check(`${name}/premultiplied/quantize/16/dither`, (await quantize(image, 16, { dither: true })).data);
        check(`${name}/premultiplied/map/16`, (await quantize(image, clustering.getPalette(16))).data);
    }, timeLimit(60_000));

});

it('golden.json has no stale entries', () => {
    if (!update) {expect(Object.keys(golden).sort()).toEqual(Object.keys(actual).sort());}
});
