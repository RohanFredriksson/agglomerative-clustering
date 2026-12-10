// Spike for the 5.0 API pitch (docs/superpowers/specs/2026-12-10-5-0-api-shapes.html): can a clustering be cut in plain
// JavaScript, synchronously and without the WebAssembly module, giving the same palettes and weights as 4.x's
// clustering.getPalette(k) and getSwatches(k)? The port (cut.mjs, of _get_palette_from_clustering and _get_palette_weights
// in src/clustering.cpp) is checked against dist/index.mjs on every k of several clusterings, and timed.
//
//   node bench/spikes/api-5/js-cut.mjs > bench/spikes/api-5/results-js-cut.txt
import { readFileSync } from 'node:fs';
import { buildClustering, Clustering } from '../../../dist/index.mjs';

import { cut as cutWith } from './cut.mjs';

const cut = (bytes, k) => cutWith(bytes, k, { weights: true });

const same = (a, b) => a.length === b.length && a.every((v, i) => v === b[i]);

// Images: the v3 fixture, a smooth gradient, noise with many distinct colours (some partly transparent), at both colour spaces.
function gradient(w, h) {
    const d = new Uint8Array(w * h * 4);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
        const i = 4 * (y * w + x); d[i] = (x * 255) / w; d[i + 1] = (y * 255) / h; d[i + 2] = ((x + y) * 127) / (w + h); d[i + 3] = 255;
    }
    return { data: d, format: 'rgba', width: w, height: h };
}
function noise(w, h, alpha) {
    let s = 12345;
    const r = () => ((s = (s * 1103515245 + 12345) >>> 0) >>> 24);
    const d = new Uint8Array(w * h * 4);
    for (let i = 0; i < d.length; i += 4) { d[i] = r(); d[i + 1] = r(); d[i + 2] = r(); d[i + 3] = alpha ? r() : 255; }
    return { data: d, format: 'rgba', width: w, height: h };
}

const cases = [
    ['fixture v3.bin', new Clustering(new Uint8Array(readFileSync(new URL('../../../fixtures/clusterings/v3.bin', import.meta.url))))],
    ['gradient 512x512 rgb', await buildClustering(gradient(512, 512))],
    ['gradient 512x512 oklab', await buildClustering(gradient(512, 512), { colorSpace: 'oklab' })],
    ['lcg noise 512x512 rgb', await buildClustering(noise(512, 512, false))],
    ['lcg noise 512x512 alpha', await buildClustering(noise(512, 512, true))],
    ['lcg noise 512x512 precision 5', await buildClustering(noise(512, 512, false), { precision: 5 })],
];

for (const [name, clustering] of cases) {
    const { maxColors } = await clustering.getClusteringInfo();
    const ks = [];
    for (let k = 1; k <= maxColors; k += k < 300 ? 1 : Math.ceil(maxColors / 400)) ks.push(k);
    ks.push(maxColors, maxColors + 5);
    let mismatches = 0;
    for (const k of ks) {
        const wasm = await clustering.getSwatches(k);
        const js = cut(clustering, k);
        if (!js || !same(js.palette, wasm.palette) || !same(js.weights, wasm.weights)) mismatches++;
    }
    // Timing at k = 16, 256 and the largest k: JS cut against the WebAssembly method (module already loaded).
    const time = (fn, reps) => { const t = performance.now(); for (let i = 0; i < reps; i++) fn(); return (performance.now() - t) / reps; };
    const timeAsync = async (fn, reps) => { const t = performance.now(); for (let i = 0; i < reps; i++) await fn(); return (performance.now() - t) / reps; };
    const rows = [];
    for (const k of [16, 256, maxColors]) {
        const reps = k > 1000 ? 20 : 500;
        const js = time(() => cut(clustering, k), reps);
        const wasm = await timeAsync(() => clustering.getSwatches(k), reps);
        rows.push(`k=${k}: js ${js.toFixed(3)} ms, wasm getSwatches ${wasm.toFixed(3)} ms`);
    }
    console.log(`${name}: ${maxColors} colours, ${ks.length} cuts compared, ${mismatches} mismatches`);
    for (const r of rows) console.log(`  ${r}`);
}
