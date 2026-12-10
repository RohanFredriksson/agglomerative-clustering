// The JavaScript cut (Clustering's getPalette and getSwatches, in src/shared.js) against the C++ replay, which stays in
// the WebAssembly for quantize(image, k): the two must accept and reject the same clusterings and cut the same palettes
// at every k. The oracle for palettes is this build's _get_palette_from_clustering export, called directly; for weights
// it is 4.5.0's getSwatches (the agglomerative-clustering-4 dev dependency), whose weights came from the C++
// _get_palette_weights that 5.0 no longer ships.
import { describe, it, expect, beforeAll } from 'vitest';
import { readFileSync, readdirSync, existsSync } from 'node:fs';
import createWasmModule from '../dist/clustering.js';
import { Clustering, buildClustering } from '../dist/index.mjs';
import * as four from 'agglomerative-clustering-4';
import { KODAK_IMAGES, ensureImage, getImageRgba } from '../fixtures/kodak.js';
import { timeLimit } from './timeout.js';

let wasm;
beforeAll(async () => {wasm = await createWasmModule({print: () => {}, printErr: () => {}});});

// The C++ cut: the palette's bytes, or null where it reports a clustering whose records don't fit together.
const wasmCut = (bytes, k) => {
    const input = wasm._malloc(Math.max(1, bytes.length));
    wasm.HEAPU8.set(bytes, input);
    try {
        const output = wasm._get_palette_from_clustering(input, bytes.length, k);
        if (!output) {return null;}
        const length = wasm.HEAPU8[output] | (wasm.HEAPU8[output + 1] << 8) | (wasm.HEAPU8[output + 2] << 16) | (wasm.HEAPU8[output + 3] << 24);
        const palette = wasm.HEAPU8.slice(output + 4, output + 4 + length);
        wasm._free(output);
        return palette;
    } finally {wasm._free(input);}
};

// The JavaScript cut, or null where it rejects the clustering (constructor or cut).
const jsCut = (bytes, k) => {
    try {return new Clustering(bytes).getPalette(k).bytes;} catch (error) {
        if (error.code === 'invalid-clustering' || error.code === 'unsupported-version') {return null;}
        throw error;
    }
};

const fixture = (name) => new Uint8Array(readFileSync(new URL(`../fixtures/clusterings/${name}`, import.meta.url)));

// Sizes to check: every k up to `all`, then a spread up to maxColors and past it.
const sizes = (maxColors, all = 300) => {
    const list = [];
    for (let k = 1; k <= Math.min(all, maxColors + 2); k++) {list.push(k);}
    for (let k = all; k < maxColors; k += Math.max(1, Math.floor(maxColors / 97))) {list.push(k);}
    list.push(maxColors - 1, maxColors, maxColors + 1, 2 ** 31 - 1);
    return [...new Set(list.filter((k) => k >= 1))];
};

const expectSameCuts = (bytes, maxColors, label) => {
    for (const k of sizes(maxColors)) {
        expect(jsCut(bytes, k), `${label}, k = ${k}`).toEqual(wasmCut(bytes, k));
    }
};

const image = (width, height, seed, colours) => {
    const data = new Uint8Array(width * height * 4);
    let s = seed;
    const next = () => (s = s * 16807 % 2147483647) / 2147483647;
    const centres = Array.from({length: colours}, () => [next() * 255, next() * 255, next() * 255]);
    for (let i = 0; i < width * height; i++) {
        const c = centres[Math.floor(next() * colours)];
        for (let j = 0; j < 3; j++) {data[4 * i + j] = Math.max(0, Math.min(255, Math.round(c[j] + (next() - 0.5) * 40)));}
        data[4 * i + 3] = next() < 0.1 ? Math.floor(next() * 256) : 255;
    }
    return {data, format: 'rgba', width, height};
};

describe('the JavaScript cut matches the C++ cut', () => {

    it('on the stored fixtures (format 2 and 3)', () => {
        for (const name of ['v2.bin', 'v3.bin']) {
            const bytes = fixture(name);
            expectSameCuts(bytes, new Clustering(bytes).maxColors, name);
        }
    });

    it('on generated clusterings: RGB and OKLab, every precision, alpha weighted and ignored, a transparent cutoff', async () => {
        const cases = [
            {}, {colorSpace: 'oklab'}, {precision: 4}, {precision: 6, colorSpace: 'oklab'}, {alpha: 'ignore'}, {transparent: 100},
            {precision: 1}, {precision: 2, alpha: 'ignore'},
        ];
        for (const [index, options] of cases.entries()) {
            const clustering = await buildClustering(image(97, 61, 1234 + index, 3 + index * 5), options);
            expectSameCuts(clustering.bytes, clustering.maxColors, JSON.stringify(options));
        }
    }, timeLimit(60000));

    it('on every single bit flip of the format 3 fixture, without its checksum: both accept or both reject, with the same palette', () => {
        const original = fixture('v3.bin');
        // A zero checksum is read unchecked (as from 3.0.0-beta.1), so the records' own checks are what is compared.
        const unchecked = original.slice();
        unchecked.fill(0, 17, 21);
        const ks = [1, 2, 3, 5, 8, 17, 64, 1000];
        for (let bit = 0; bit < unchecked.length * 8; bit++) {
            const bytes = unchecked.slice();
            bytes[bit >> 3] ^= 1 << (bit & 7);
            for (const k of ks) {
                const js = jsCut(bytes, k), cpp = wasmCut(bytes, k);
                // The constructor reads the header first (unsupported-version, an impossible length), where the C++
                // replay returns null or what fits: only a palette that both give is compared, and the JavaScript
                // must not accept what the C++ rejects.
                if (cpp === null) {expect(js, `bit ${bit}, k = ${k}`).toBe(null);}
                if (js !== null) {expect(js, `bit ${bit}, k = ${k}`).toEqual(cpp);}
            }
        }
    }, timeLimit(120000));

});

describe('the fuzzer corpus', () => {

    // fuzz_clustering_bytes's corpus: the stored fixtures, and what scripts/native.sh fuzz has found locally
    // (build/native/corpus, gitignored; CI's fuzz job keeps its own).
    const corpus = new URL('../build/native/corpus/fuzz_clustering_bytes/', import.meta.url);
    const inputs = [fixture('v1.bin'), fixture('v2.bin'), fixture('v3.bin')];
    if (existsSync(corpus)) {for (const name of readdirSync(corpus)) {inputs.push(new Uint8Array(readFileSync(new URL(name, corpus))));}}

    it(`is accepted and rejected as the C++ replay does, with the same palettes (${inputs.length} inputs)`, () => {
        for (const [index, bytes] of inputs.entries()) {
            for (const k of [1, 2, 3, 7, 16, 255, 256, 1000]) {
                const js = jsCut(bytes, k), cpp = wasmCut(bytes, k);
                if (cpp === null) {expect(js, `input ${index}, k = ${k}`).toBe(null);}
                if (js !== null) {expect(js, `input ${index}, k = ${k}`).toEqual(cpp);}
            }
        }
    }, timeLimit(60000));

});

describe('the JavaScript weights match 4.5.0', () => {

    it('on the format 3 fixture and generated clusterings, at every k', async () => {
        const all = [fixture('v3.bin')];
        for (const [index, options] of [{}, {colorSpace: 'oklab'}, {precision: 5}, {transparent: 64}].entries()) {
            all.push((await buildClustering(image(83, 47, 77 + index, 4 + index * 6), options)).bytes);
        }
        for (const bytes of all) {
            const clustering = new Clustering(bytes);
            const old = new four.Clustering(bytes);
            for (const k of sizes(clustering.maxColors, 120)) {
                const mine = clustering.getSwatches(k);
                const theirs = await old.getSwatches(k);
                expect(mine.palette.bytes, `k = ${k}`).toEqual(new Uint8Array(theirs.palette));
                expect(mine.weights, `k = ${k}`).toEqual(theirs.weights);
                expect(mine.shares, `k = ${k}`).toEqual(theirs.shares);
            }
            expect(clustering.getClusteringInfo()).toEqual({...(await old.getClusteringInfo())});
        }
    }, timeLimit(120000));

});

describe('at very large k (kodim14, where clusters share colours from k = 50,271)', () => {

    let bytes;
    beforeAll(async () => {
        const {rgba, width, height} = await getImageRgba(await ensureImage(KODAK_IMAGES[13]));
        bytes = (await buildClustering({data: rgba, format: 'rgba', width, height})).bytes;
    }, timeLimit(120000));

    it('cuts the same palettes as the C++, and the same weights as 4.5.0', async () => {
        const clustering = new Clustering(bytes);
        const old = new four.Clustering(bytes);
        const ks = [50270, 50271, 53363, 54468, 54469, clustering.maxColors - 1, clustering.maxColors];
        for (const k of ks) {
            expect(clustering.getPalette(k).bytes, `k = ${k}`).toEqual(wasmCut(bytes, k));
            const swatches = clustering.getSwatches(k);
            expect(swatches.weights, `k = ${k}`).toEqual((await old.getSwatches(k)).weights);
        }
    }, timeLimit(120000));

});
