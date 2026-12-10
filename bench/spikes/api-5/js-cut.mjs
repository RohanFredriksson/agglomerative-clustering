// Spike for the 5.0 API pitch (docs/superpowers/specs/2026-12-10-5-0-api-shapes.html): can a clustering be cut in plain
// JavaScript, synchronously and without the WebAssembly module, giving the same palettes and weights as 4.x's
// clustering.getPalette(k) and getSwatches(k)? A port of _get_palette_from_clustering and _get_palette_weights
// (src/clustering.cpp), checked against dist/index.mjs on every k of several clusterings, and timed.
//
//   node bench/spikes/api-5/js-cut.mjs > bench/spikes/api-5/results-js-cut.txt
import { readFileSync } from 'node:fs';
import { buildClustering, Clustering } from '../../../dist/index.mjs';

const u32 = (b, at) => (b[at] | (b[at + 1] << 8) | (b[at + 2] << 16) | (b[at + 3] << 24)) >>> 0;

// Version 3 only (what 4.x writes). Returns { palette: Uint8Array, weights: Float64Array } or null for records that
// don't fit together, as the C++ does.
function cut(bytes, k) {
    const header = bytes[2], record = bytes[3];
    const empty = bytes.length < header + 3;
    if (empty || k < 1) return { palette: new Uint8Array(0), weights: new Float64Array(0) };
    const body = header;
    const merges = Math.floor((bytes.length - header - 3) / record);
    const splits = Math.min(k - 1, merges);
    const key = (at) => (bytes[at] << 16) | (bytes[at + 1] << 8) | bytes[at + 2];

    // Colours of the current clusters, in palette order, with a count of the clusters that have each.
    const order = [key(body)];
    const entries = new Map([[order[0], { slot: 0, clusters: 1 }]]);
    const listed = (c) => { const e = entries.get(c); return e && e.clusters > 0 ? e : null; };
    const colour = [key(body)];
    const weight = [u32(bytes, 8)];

    for (let i = 0; i < splits; i++) {
        const at = body + 3 + record * i;
        const parent = key(at), heavy = key(at + 3), light = key(at + 6);
        const index = u32(bytes, at + 9), lightWeight = u32(bytes, at + 13);
        if (index > i || colour[index] !== parent || lightWeight > weight[index]) return null;
        weight[index] -= lightWeight; colour[index] = heavy;
        weight.push(lightWeight); colour.push(light);

        const found = listed(parent);
        if (!found) return null;
        const slot = found.slot;
        const freed = --found.clusters === 0;
        const heavier = listed(heavy);
        if (heavier) {
            heavier.clusters++;
            if (freed) {
                order.splice(slot, 1);
                for (const e of entries.values()) if (e.clusters > 0 && e.slot > slot) e.slot--;
            }
        } else if (freed) {
            order[slot] = heavy; entries.set(heavy, { slot, clusters: 1 });
        } else {
            entries.set(heavy, { slot: order.length, clusters: 1 }); order.push(heavy);
        }
        const lighter = listed(light);
        if (lighter) lighter.clusters++;
        else { entries.set(light, { slot: order.length, clusters: 1 }); order.push(light); }
    }

    const palette = new Uint8Array(order.length * 3);
    order.forEach((c, j) => { palette[3 * j] = c >> 16; palette[3 * j + 1] = (c >> 8) & 255; palette[3 * j + 2] = c & 255; });
    const pixels = 2 ** bytes[7] / (bytes[6] === 1 ? 255 : 1);
    const weights = new Float64Array(order.length);
    for (let id = 0; id < colour.length; id++) {
        const e = entries.get(colour[id]);
        if (!e || e.clusters === 0) return null;
        weights[e.slot] += weight[id] * pixels;
    }
    return { palette, weights };
}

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
