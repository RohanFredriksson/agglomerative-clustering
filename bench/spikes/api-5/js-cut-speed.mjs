// The 5.0 JavaScript cut (Clustering's getPalette and getSwatches) against the WebAssembly cut on a clustering of about a
// million colours (1024×1024 noise, 21 MB): the spec's beta.1 exit criterion is the JavaScript within twice the
// WebAssembly time at every k. The WebAssembly side is this build's _get_palette_from_clustering export, called on the
// bytes already in the heap (so it pays no copy), and 4.5.0's getSwatches (the C++ _get_palette_weights). Also the
// constructor (header and checksum) and a read of `bytes` (a copy). Medians of 7 (5 for 4.5.0), after up to 200 ms of warm-up runs.
// node bench/spikes/api-5/js-cut-speed.mjs (after npm run build) → results-js-cut-speed.txt
import createWasmModule from '../../../dist/clustering.js';
import { buildClustering, Clustering } from '../../../dist/index.mjs';
import * as four from 'agglomerative-clustering-4';

const w = 1024, h = 1024, data = new Uint8Array(w * h * 4);
for (let o = 0; o < data.length; o += 65536) crypto.getRandomValues(data.subarray(o, o + 65536));
for (let i = 3; i < data.length; i += 4) data[i] = 255;
const clustering = await buildClustering({ data, format: 'rgba', width: w, height: h });
const bytes = clustering.bytes;
console.log(`node ${process.version}; colours ${clustering.maxColors}, bytes ${bytes.length}`);

const median = (runs) => runs.sort((a, b) => a - b)[runs.length >> 1];
const time = (f, n = 7) => { for (let i = 0, end = performance.now() + 200; i < 200 && performance.now() < end; i++) f(); const r = []; for (let i = 0; i < n; i++) { const s = performance.now(); f(); r.push(performance.now() - s); } return median(r); };
const timeAsync = async (f, n = 5) => { const r = []; for (let i = 0; i < n; i++) { const s = performance.now(); await f(); r.push(performance.now() - s); } return median(r); };

const wasm = await createWasmModule({ print: () => {}, printErr: () => {} });
const pointer = wasm._malloc(bytes.length);
wasm.HEAPU8.set(bytes, pointer);
const wasmCut = (k) => { const out = wasm._get_palette_from_clustering(pointer, bytes.length, k); wasm._free(out); };
const old = new four.Clustering(bytes);

console.log('new Clustering(bytes) (header and checksum), ms', time(() => new Clustering(bytes)).toFixed(1));
console.log('clustering.bytes (a copy), ms', time(() => clustering.bytes).toFixed(1));
console.log('k          JS palette   WASM palette   ratio   JS swatches   4.5.0 swatches   ratio');
for (const k of [16, 256, 4096, 65536, 262144, clustering.maxColors]) {
    const js = time(() => clustering.getPalette(k));
    const cpp = time(() => wasmCut(k));
    const jsS = time(() => clustering.getSwatches(k));
    const cppS = await timeAsync(() => old.getSwatches(k));
    console.log(`${String(k).padEnd(10)} ${js.toFixed(2).padStart(10)} ${cpp.toFixed(2).padStart(14)} ${(js / cpp).toFixed(2).padStart(7)} ${jsS.toFixed(2).padStart(13)} ${cppS.toFixed(2).padStart(16)} ${(jsS / cppS).toFixed(2).padStart(7)}`);
}
