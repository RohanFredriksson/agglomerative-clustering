import { describe, it, expect } from 'vitest';
import * as ac from '../dist/index.mjs';
import { createWorker } from '../dist/worker.mjs';
import { buildClustering, buildPalette, quantize, quantizeToIndices, Clustering, Palette } from '../dist/index.mjs';
import { timeLimit } from './timeout.js';
import { rgba } from './image.js';

// A minimal valid 2x2 solid red RGBA image.
const validBytes = new Uint8Array([
    255, 0, 0, 255,
    255, 0, 0, 255,
    255, 0, 0, 255,
    255, 0, 0, 255,
]);
const validImage = rgba(validBytes, 2);

describe('image input validation', () => {

    it('throws on null', async () => {
        await expect(buildClustering(null)).rejects.toThrow();
    });

    it('throws on a plain array', async () => {
        await expect(buildClustering([255, 0, 0, 255])).rejects.toThrow();
    });

    it('throws on object missing data', async () => {
        await expect(buildClustering({ format: 'rgba' })).rejects.toThrow('Invalid image');
    });

    it('throws on object missing format', async () => {
        await expect(buildClustering({ data: validBytes, width: 2, height: 2 })).rejects.toThrow('Invalid image');
    });

    it('throws when data is not Uint8Array or Uint8ClampedArray', async () => {
        await expect(buildClustering({ data: [255, 0, 0, 255], format: 'rgba', width: 1, height: 1 })).rejects.toThrow('Invalid image data');
    });

    it('throws on unsupported format string', async () => {
        await expect(buildClustering({ ...validImage, format: 'argb' })).rejects.toThrow('Invalid format');
    });

    it('accepts Uint8ClampedArray data', async () => {
        const clamped = { ...validImage, data: new Uint8ClampedArray(validBytes) };
        await expect(buildClustering(clamped)).resolves.toBeInstanceOf(Clustering);
    });

    it('accepts rgb format', async () => {
        const rgbImage = { data: new Uint8Array([255, 0, 0, 255, 0, 0, 255, 0, 0, 255, 0, 0]), format: 'rgb', width: 2, height: 2 };
        await expect(buildClustering(rgbImage)).resolves.toBeInstanceOf(Clustering);
    });

});

describe('k validation', () => {

    it('throws on k = 0', async () => {
        await expect(buildPalette(validImage, 0)).rejects.toThrow('Invalid k');
    });

    it('throws on negative k', async () => {
        await expect(buildPalette(validImage, -1)).rejects.toThrow('Invalid k');
    });

    it('throws on non-integer k', async () => {
        await expect(buildPalette(validImage, 1.5)).rejects.toThrow('Invalid k');
    });

    it('throws on string k', async () => {
        await expect(buildPalette(validImage, '4')).rejects.toThrow('Invalid k');
    });

    it('throws on k = 0 for quantize', async () => {
        await expect(quantize(validImage, 0)).rejects.toThrow('Invalid k');
    });

    it('accepts k = 1', async () => {
        await expect(buildPalette(validImage, 1)).resolves.toBeInstanceOf(Palette);
    });

});

describe('image length validation', () => {

    it('throws when an rgba image is not a whole number of pixels', async () => {
        await expect(buildClustering({ data: new Uint8Array(6), format: 'rgba', width: 1, height: 1 })).rejects.toThrow('multiple of 4');
        await expect(quantize({ data: new Uint8Array(7), format: 'rgba', width: 1, height: 1 }, 2)).rejects.toThrow('multiple of 4');
    });

    it('throws when an rgb image is not a whole number of pixels', async () => {
        await expect(buildPalette({ data: new Uint8Array(4), format: 'rgb', width: 1, height: 1 }, 2)).rejects.toThrow('multiple of 3');
    });

});

describe('typed array views', () => {

    // Red pixels framed by green ones in the same buffer: a view of the middle must only see red.
    const backing = new Uint8ClampedArray(4 * 6);
    for (let p = 0; p < 6; p++) {backing.set(p >= 2 && p < 4 ? [255, 0, 0, 255] : [0, 255, 0, 255], p * 4);}
    const view = backing.subarray(8, 16);

    it('reads only the bytes of a Uint8ClampedArray subarray', async () => {
        expect(Array.from((await buildPalette({ data: view, format: 'rgba', width: 2, height: 1 }, 4)).bytes)).toEqual([255, 0, 0]);
    });

    it('quantizes only the bytes of a Uint8ClampedArray subarray', async () => {
        const result = await quantize({ data: view, format: 'rgba', width: 2, height: 1 }, 4);
        expect(Array.from(result.data)).toEqual(Array.from(view));
    });

});

describe('a palette passed where a clustering is expected', () => {

    it('is rejected for every palette size, instead of being mistaken for a clustering', async () => {
        // 1.x clusterings were recognised by their length alone, so palettes of 1, 3, 4, 6, 7, 9 ... colours used to be
        // accepted as clusterings and returned nonsense.
        const palette = (await buildPalette(validImage, 4)).bytes;
        for (let colours = 1; colours <= 70; colours++) {
            const sized = new Uint8Array(colours * 3).map((_, i) => palette[i % palette.length]);
            expect(() => new Clustering(sized), `${colours} colours`).toThrow(expect.objectContaining({ code: 'invalid-clustering' }));
        }
        expect(() => new Clustering(new Uint8Array(0))).toThrow(expect.objectContaining({ code: 'invalid-clustering' }));
    });

});

describe('bare typed arrays', () => {

    it('explains what to do with a Uint8ClampedArray such as imageData.data', async () => {
        for (const bare of [new Uint8ClampedArray(16), new Float32Array(4), new Int8Array(8), new DataView(new ArrayBuffer(8))]) {
            const error = await buildPalette(bare, 2).catch((e) => e);
            expect(error.code).toBe('invalid-argument');
            expect(error.message).toContain('ImageData');
            expect(error.message).toContain("format: 'rgba'");
        }
        // a Node Buffer is a Uint8Array, so it gets that message
        expect((await buildPalette(Buffer.alloc(16, 7), 2).catch((e) => e)).message).toContain('received a bare Uint8Array (16 bytes)');
    });

});

describe('options and image dimensions', () => {

    it('rejects options that are not an ordinary object, instead of ignoring them', async () => {
        for (const options of [new Map([['dither', true]]), new Date(0), new ArrayBuffer(8), new Uint8Array(4), new DataView(new ArrayBuffer(8)), /re/, () => ({}), 'dither', 5, true, null, [], new Set(['dither'])]) {
            await expect(buildPalette(validImage, 4, options), String(options)).rejects.toMatchObject({ code: 'invalid-argument' });
            await expect(quantize(validImage, 4, options)).rejects.toMatchObject({ code: 'invalid-argument' });
        }
    });

    it('accepts class instances and objects without a prototype as options', async () => {
        class Settings {constructor() {this.precision = 6;}}
        const bare = Object.assign(Object.create(null), { precision: 6 });
        const expected = (await buildPalette(validImage, 4, { precision: 6 })).toJSON();
        expect((await buildPalette(validImage, 4, new Settings())).toJSON()).toEqual(expected);
        expect((await buildPalette(validImage, 4, bare)).toJSON()).toEqual(expected);
    });

    it('validates the width and height of a RawImage', async () => {
        const data = new Uint8Array(4 * 6);    // 6 pixels
        for (const bad of [{ width: -3, height: -2 }, { width: 1.5, height: 4 }, { width: NaN, height: 2 }, { width: '3', height: 2 }, { width: 6, height: -1 }, { width: 3, height: 2.5 }, { width: 4, height: 3 }, { width: 2, height: 2 }, { width: 0, height: 0 }, {}, { width: 3 }, { height: 2 }]) {
            await expect(buildPalette({ data, format: 'rgba', ...bad }, 2), JSON.stringify(bad)).rejects.toMatchObject({ code: 'invalid-argument' });
        }
        for (const good of [{ width: 3, height: 2 }, { width: 6, height: 1 }, { width: 1, height: 6 }]) {
            await expect(buildPalette({ data, format: 'rgba', ...good }, 2), JSON.stringify(good)).resolves.toBeInstanceOf(Palette);
        }
        const mapped = await quantize({ data, format: 'rgba', width: 3, height: 2 }, 2);
        expect([mapped.width, mapped.height]).toEqual([3, 2]);
        // An empty image may be 0 x 0.
        await expect(buildPalette({ data: new Uint8Array(0), format: 'rgba', width: 0, height: 0 }, 2)).resolves.toBeInstanceOf(Palette);
    });

});

describe('palette validation', () => {

    it('throws when the palette is not bytes', async () => {
        await expect(quantize(validImage, 'ff0000')).rejects.toThrow('Invalid k');
        await expect(quantize(validImage, 'ff0000')).rejects.toThrow('or a palette');
        await expect(quantize(validImage, [1, 2])).rejects.toThrow('Invalid palette');
    });

    it('throws when the palette is not whole RGB triples', async () => {
        await expect(quantize(validImage, new Uint8Array([255, 0, 0, 0]))).rejects.toThrow('multiple of 3');
    });

    it('rejects a plain array that is not flat bytes, instead of silently turning it into zeros or wrapping it', async () => {
        const threeColours = [[255, 0, 0], [0, 255, 0], [0, 0, 255]];     // length 3: the shape gifenc and fast-png use
        for (const palette of [threeColours, ['255', '0', '0'], [1.5, 2, 3], [NaN, 0, 0], [300, 0, 0], [-5, 0, 0], [null, 0, 0], [undefined, 0, 0]]) {
            await expect(quantize(validImage, palette)).rejects.toMatchObject({ code: 'invalid-argument' });
            await expect(quantizeToIndices(validImage, palette)).rejects.toMatchObject({ code: 'invalid-argument' });
            expect(() => new Palette(palette)).toThrow(expect.objectContaining({ code: 'invalid-argument' }));
        }
        await expect(quantize(validImage, threeColours)).rejects.toThrow('not an array of [r, g, b] colours');
    });

    it('accepts Uint8ClampedArray and plain array palettes', async () => {
        const expected = await quantize(validImage, new Uint8Array([255, 0, 0, 0, 0, 255]));
        expect(await quantize(validImage, new Uint8ClampedArray([255, 0, 0, 0, 0, 255]))).toEqual(expected);
        expect(await quantize(validImage, [255, 0, 0, 0, 0, 255])).toEqual(expected);
        expect(await quantize(validImage, new Palette([255, 0, 0, 0, 0, 255]))).toEqual(expected);
    });

});

describe('an image object without a format', () => {
    it('says what to add', async () => {
        const error = await buildPalette({ data: new Uint8ClampedArray(16), width: 2, height: 2 }, 3).catch((e) => e);
        expect(error.code).toBe('invalid-argument');
        expect(error.message).toContain("add format: 'rgba'");
    });
});

// Arguments are validated in the order they are given, so the error you get is always about the first wrong one, whatever
// else is wrong, and the same in every function.
describe('the order arguments are checked in', () => {
    const image = rgba(new Uint8Array(16).map((_, i) => i * 13), 2);
    const bad = { image: 'not an image', clustering: new Uint8Array(5), palette: new Uint8Array(5), k: 0, options: { nope: 1 } };
    const message = { image: 'Invalid image', clustering: 'Invalid clustering', palette: 'Invalid palette', k: 'Invalid k', options: "Invalid option 'nope'" };
    let clustering, palette;
    // [function, its parameters]: quantize and quantizeToIndices take k or a palette in one place, so each is listed twice.
    const signatures = [
        ['buildClustering', ['image', 'options']],
        ['buildPalette', ['image', 'k', 'options']],
        ['quantize', ['image', 'k', 'options']],
        ['quantize', ['image', 'palette', 'options']],
        ['quantizeToIndices', ['image', 'k', 'options']],
        ['quantizeToIndices', ['image', 'palette', 'options']],
        ['chooseFrom', ['clustering', 'palette', 'k', 'options']],
    ];

    it('reports the first wrong argument of every function', async () => {
        clustering = await buildClustering(image);
        palette = await buildPalette(image, 2);
        const good = { image, clustering, palette, k: 2, options: undefined };
        for (const [name, params] of signatures) {
            for (let wrongFrom = 0; wrongFrom < params.length; wrongFrom++) {
                // Everything before `wrongFrom` is valid; it and everything after it are wrong.
                const args = params.map((param, i) => (i < wrongFrom ? good[param] : bad[param]));
                const error = await ac[name](...args).then(() => null, (e) => e);
                expect(error && error.message, `${name}(${params}) with ${params[wrongFrom]} and the rest wrong`).toContain(message[params[wrongFrom]]);
            }
        }
        // the cuts, which are synchronous, take only k
        for (const name of ['getPalette', 'getSwatches']) {
            expect(() => clustering[name](0)).toThrow('Invalid k');
        }
    });
});

describe('options objects are read once, as a plain copy', () => {
    const image = rgba(new Uint8Array(40 * 4).map((_, i) => (i * 37) & 255), 8);

    it('honours inherited options, and still rejects an inherited unknown one', async () => {
        const defaults = { colorSpace: 'oklab', precision: 6 };
        const layered = Object.create(defaults);
        expect((await ac.buildPalette(image, 4, layered)).toJSON()).toEqual((await ac.buildPalette(image, 4, { ...defaults })).toJSON());
        const typo = Object.create({ colorSpce: 'oklab' });
        await expect(ac.buildPalette(image, 4, typo)).rejects.toThrow("Invalid option 'colorSpce'");
        // a key that is only a name, even '__proto__' as an own key (what JSON.parse makes)
        await expect(ac.buildPalette(image, 4, JSON.parse('{"__proto__": {"colorSpace": "oklab"}}'))).rejects.toThrow("Invalid option '__proto__'");
    });

    it('reads each property once, so what is validated is what is used', async () => {
        let reads = 0;
        // 'rgb' the first time it is read, 'oklab' after: a second read would use a value that was never validated.
        const tricky = { get colorSpace() { reads++; return reads === 1 ? 'rgb' : 'oklab'; } };
        expect((await ac.buildPalette(image, 4, tricky)).toJSON()).toEqual((await ac.buildPalette(image, 4, { colorSpace: 'rgb' })).toJSON());
        expect(reads).toBe(1);
        await expect(ac.init({ get wasm() { throw new Error('read'); } })).rejects.toThrow('read');
    });

    it('works the same through the worker, which structured cloning would otherwise strip', async () => {
        const worker = createWorker();
        try {
            const layered = Object.create({ colorSpace: 'oklab', precision: 6 });
            expect((await worker.buildPalette(image, 4, layered)).toJSON()).toEqual((await ac.buildPalette(image, 4, { colorSpace: 'oklab', precision: 6 })).toJSON());
            await expect(worker.buildPalette(image, 4, Object.create({ colorSpce: 'oklab' }))).rejects.toThrow("Invalid option 'colorSpce'");
            let reads = 0;
            await worker.buildPalette(image, 4, { get colorSpace() { reads++; return 'rgb'; } });
            expect(reads).toBe(1);
            // with a progress callback too (which takes the controls path)
            expect((await worker.buildPalette(image, 4, Object.assign(Object.create({ colorSpace: 'oklab' }), { onProgress() {} }))).toJSON())
                .toEqual((await ac.buildPalette(image, 4, { colorSpace: 'oklab' })).toJSON());
        } finally {
            await worker.terminate();
        }
    });
});

describe('encoded image files passed as pixels', () => {
    const pad = (bytes, to = 64) => { const out = new Uint8Array(to); out.set(bytes); return out; };
    const ascii = (text) => Array.from(text, (c) => c.charCodeAt(0));
    const files = {
        PNG: [0x89, ...ascii('PNG'), 0x0D, 0x0A, 0x1A, 0x0A, 0, 0, 0, 13],
        JPEG: [0xFF, 0xD8, 0xFF, 0xE0, 0, 16, ...ascii('JFIF'), 0],
        GIF: ascii('GIF89a'),
        WebP: [...ascii('RIFF'), 0, 0, 0, 0, ...ascii('WEBP'), ...ascii('VP8 ')],
        TIFF: [0x49, 0x49, 0x2A, 0, 8, 0, 0, 0, 5, 0],
        AVIF: [0, 0, 0, 28, ...ascii('ftypavif')],
        HEIC: [0, 0, 0, 24, ...ascii('ftypheic')],
    };

    it('are recognised, named, and told how to decode', async () => {
        for (const [format, bytes] of Object.entries(files)) {
            for (const call of [(i) => ac.buildPalette(i, 4), (i) => ac.buildClustering(i), (i) => ac.quantize(i, 4), (i) => ac.quantizeToIndices(i, 4)]) {
                const error = await call(pad(bytes)).catch((e) => e);
                expect(error.code, format).toBe('invalid-argument');
                expect(error.message, format).toContain(`encoded ${format} file`);
                expect(error.message).toContain('{ data, format, width, height }');
            }
        }
    });

    it('recognises a big-endian TIFF too', async () => {
        const tiff = new Uint8Array(64); tiff.set([0x4D, 0x4D, 0, 0x2A, 0, 0, 0, 8, 0, 5]);
        expect((await ac.buildPalette(tiff, 4).catch((e) => e)).message).toContain('encoded TIFF file');
    });

    it('recognises a BMP by its own length and header, not just its first two bytes', async () => {
        const bmp = new Uint8Array(64); bmp.set(ascii('BM')); bmp[2] = 64; bmp[14] = 40;
        expect((await ac.buildPalette(bmp, 4).catch((e) => e)).message).toContain('encoded BMP file');
        // 'BM' at the start of ordinary pixels is not a file: they get the bare-array message
        const pixels = new Uint8Array(64).map((_, i) => (i * 11) & 255); pixels.set(ascii('BM'));
        expect((await ac.buildPalette(pixels, 4).catch((e) => e)).message).toContain('received a bare Uint8Array');
    });

    it('are only looked for in a bare Uint8Array: an object that says what its bytes are is believed', async () => {
        const looksLikeAPng = pad(files.PNG);
        expect((await ac.buildPalette(rgba(looksLikeAPng, 4), 4)).size).toBeGreaterThan(0);
        expect((await ac.quantize(rgba(looksLikeAPng, 4), 4)).data.length).toBe(64);
        // so raw pixels that begin like a file can always be passed
        expect((await ac.buildClustering(rgba(pad(files.GIF), 4))).maxColors).toBeGreaterThan(0);
    });

    it('do not catch ordinary pixel data, including images that start with a bright, pale pixel', async () => {
        for (const first of [[255, 216, 255, 255], [255, 216, 255, 0], [0, 0, 1, 0], [137, 80, 78, 71], [71, 73, 70, 56], [73, 73, 42, 0]]) {
            const pixels = new Uint8Array(64).map((_, i) => (i * 7 + 3) & 255); pixels.set(first);
            expect((await ac.buildPalette(pixels, 4).catch((e) => e)).message, first.join()).toContain('received a bare Uint8Array');
        }
    });
});

describe('real encoded files', () => {
    it('are rejected, whatever encoder made them, and the pixels they decode to are accepted', async () => {
        const { createCanvas } = await import('canvas');
        const canvas = createCanvas(16, 16);
        const context = canvas.getContext('2d');
        context.fillStyle = '#c83'; context.fillRect(0, 0, 16, 16);
        context.fillStyle = '#38c'; context.fillRect(4, 4, 8, 8);
        for (const [type, name] of [['image/png', 'PNG'], ['image/jpeg', 'JPEG']]) {
            let file;
            try {file = new Uint8Array(canvas.toBuffer(type));} catch {continue;}     // an encoder this canvas build lacks
            const error = await ac.buildPalette(file, 4).catch((e) => e);
            expect(error.message, name).toContain(`encoded ${name} file`);
        }
        const pixels = new Uint8Array(context.getImageData(0, 0, 16, 16).data);
        expect((await ac.buildPalette(rgba(pixels, 16), 2)).size).toBe(2);
    // Loading the native canvas module for the first time can take several seconds on a busy Windows runner.
    }, timeLimit(30000));

    it('are not confused with random pixel data', async () => {
        let seed = 12345;
        const next = () => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) >>> 24);
        for (let n = 0; n < 4000; n++) {
            const error = await ac.buildClustering(new Uint8Array(32).map(next)).catch((e) => e);
            expect(error.message).toContain('received a bare Uint8Array');      // not 'encoded … file'
        }
    });
});

describe('what is said about the usual wrong things to pass as an image', () => {
    const say = async (value) => (await ac.buildPalette(value, 4).catch((e) => e));
    const cases = [
        ['a string', 'photo.png', 'Got a string'],
        ['a data URL', 'data:image/png;base64,AAAA', 'Got a string'],
        ['a plain array', [1, 2, 3, 255], 'plain array'],
        ['an ArrayBuffer', new ArrayBuffer(16), 'ArrayBuffer'],
        ['a canvas', { width: 2, height: 2, getContext() {} }, "getImageData(0, 0, canvas.width, canvas.height)"],
        ['an ImageBitmap', { width: 2, height: 2, close() {} }, 'ImageBitmap'],
        ['an image element', { width: 2, nodeName: 'IMG' }, 'image element'],
        ['a Blob', { size: 3, type: 'image/png', arrayBuffer() {} }, 'Blob or File'],
        ['undefined', undefined, 'Got undefined'],
        ['null', null, 'Got null'],
        ['a number', 7, 'Got a number'],
    ];
    for (const [name, value, expected] of cases) {
        it(`names ${name} and what to do`, async () => {
            const error = await say(value);
            expect(error.code).toBe('invalid-argument');
            expect(error.message).toContain('Invalid image');
            expect(error.message).toContain(expected);
        });
    }
});

describe('alpha and transparent together', () => {
    const sprite = rgba(new Uint8Array(40 * 4).map((_, i) => (i % 4 === 3 ? [0, 90, 255][i % 3] : (i * 17) & 255)), 8);
    it('are refused, since a cutoff replaces opacity weighting and one would be ignored', async () => {
        for (const options of [{ alpha: 'ignore', transparent: true }, { alpha: 'weight', transparent: true }, { alpha: 'weight', transparent: 200 }]) {
            for (const call of [(o) => ac.buildPalette(sprite, 4, o), (o) => ac.buildClustering(sprite, o), (o) => ac.quantize(sprite, 4, o), (o) => ac.quantizeToIndices(sprite, 4, o)]) {
                const error = await call(options).catch((e) => e);
                expect(error.code, JSON.stringify(options)).toBe('invalid-argument');
                expect(error.message).toContain('`transparent` replaces `alpha`');
            }
        }
    });

    it('are fine when only one is given, or when the cutoff is turned off', async () => {
        await ac.buildPalette(sprite, 4, { alpha: 'ignore' });
        await ac.buildPalette(sprite, 4, { transparent: true });
        await ac.buildPalette(sprite, 4, { alpha: 'ignore', transparent: false });
        await ac.buildPalette(sprite, 4, { alpha: undefined, transparent: true });
    });

    it('is refused through the worker too', async () => {
        const worker = (await import('../dist/worker.mjs')).createWorker();
        try {
            expect((await worker.buildPalette(sprite, 4, { alpha: 'ignore', transparent: true }).catch((e) => e)).code).toBe('invalid-argument');
        } finally {
            await worker.terminate();
        }
    });
});
