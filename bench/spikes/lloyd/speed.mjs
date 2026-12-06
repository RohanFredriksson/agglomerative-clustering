// Time of the recipe's parts against the same k-means loop compiled to WebAssembly (lloyd.cpp, ./build.sh first).
// RGB clustering of the Kodak photos, 10 rounds at most, medians over photos of the median of 3 runs.
//   swatches: clustering.getSwatches(detail x k), which the recipe needs and a built-in would replace with a walk of the
//             clustering's records inside the WebAssembly (not measured)
//   JS loop:  the recipe's loop (float64), as in refine-palette.mjs
//   WASM loop: lloyd.cpp (float32), including copying the points into its heap
// "same" compares the two loops' error on the swatches: float32 rounding can move a tie.
// Usage: node bench/spikes/lloyd/speed.mjs > bench/spikes/lloyd/results-speed.txt
import { buildClustering } from '../../../dist/index.mjs';
import { loadImages } from '../../lib/images.js';
import createModule from './build/lloyd.mjs';

const wasm = await createModule();
const KS = [16, 64, 256], DETAILS = [16, 64, Infinity], ROUNDS = 10;
const median = (a) => [...a].sort((x, y) => x - y)[a.length >> 1];

function jsLoop(points, weights, centres, n) {
    const label = new Int32Array(weights.length).fill(-1);
    for (let round = 0; round < ROUNDS; round++) {
        let moved = 0;
        const sums = new Float64Array(n * 3), totals = new Float64Array(n);
        for (let i = 0; i < weights.length; i++) {
            const x = points[i * 3], y = points[i * 3 + 1], z = points[i * 3 + 2];
            let best = Infinity, bestJ = 0;
            for (let j = 0; j < n; j++) {
                const dx = x - centres[j * 3], dy = y - centres[j * 3 + 1], dz = z - centres[j * 3 + 2];
                const d = dx * dx + dy * dy + dz * dz;
                if (d < best) {best = d; bestJ = j;}
            }
            if (label[i] !== bestJ) {label[i] = bestJ; moved++;}
            sums[bestJ * 3] += weights[i] * x; sums[bestJ * 3 + 1] += weights[i] * y; sums[bestJ * 3 + 2] += weights[i] * z;
            totals[bestJ] += weights[i];
        }
        if (!moved) {break;}
        for (let j = 0; j < n; j++) {if (totals[j]) {for (let c = 0; c < 3; c++) {centres[j * 3 + c] = sums[j * 3 + c] / totals[j];}}}
    }
    return centres;
}

function wasmLoop(points, weights, centres, n) {
    const m = weights.length;
    const p = wasm._allocate(m * 12), w = wasm._allocate(m * 4), c = wasm._allocate(n * 12);
    wasm.HEAPF32.set(points, p >> 2); wasm.HEAPF32.set(weights, w >> 2); wasm.HEAPF32.set(centres, c >> 2);
    wasm._refine(p, w, m, c, n, ROUNDS);
    const out = Float64Array.from(wasm.HEAPF32.subarray(c >> 2, (c >> 2) + n * 3));
    wasm._release(p); wasm._release(w); wasm._release(c);
    return out;
}

function error(points, weights, centres, n) {
    let s = 0;
    for (let i = 0; i < weights.length; i++) {
        let best = Infinity;
        for (let j = 0; j < n; j++) {
            const d = (points[i * 3] - Math.round(centres[j * 3])) ** 2 + (points[i * 3 + 1] - Math.round(centres[j * 3 + 1])) ** 2 + (points[i * 3 + 2] - Math.round(centres[j * 3 + 2])) ** 2;
            if (d < best) {best = d;}
        }
        s += weights[i] * best;
    }
    return s;
}

const rows = {}, clusterMs = [];
for await (const image of loadImages(['kodak'])) {
    const input = { data: image.rgba, format: 'rgba', width: image.width, height: image.height };
    const runs = [];
    let clustering;
    for (let run = 0; run < 3; run++) {const t0 = performance.now(); clustering = await buildClustering(input); runs.push(performance.now() - t0);}
    clusterMs.push(median(runs));
    for (const k of KS) {
        const start = await clustering.getPalette(k), n = start.length / 3;
        for (const detail of DETAILS) {
            const t = { swatches: [], js: [], wasm: [] };
            let jsOut, wasmOut, fine;
            for (let run = 0; run < 3; run++) {
                let t0 = performance.now();
                fine = await clustering.getSwatches(Math.min(detail * n, 1 << 24));
                t.swatches.push(performance.now() - t0);
                const points = Float64Array.from(fine.palette), weights = Float64Array.from(fine.weights);
                t0 = performance.now(); jsOut = jsLoop(points, weights, Float64Array.from(start), n); t.js.push(performance.now() - t0);
                t0 = performance.now(); wasmOut = wasmLoop(Float32Array.from(fine.palette), Float32Array.from(fine.weights), Float32Array.from(start), n); t.wasm.push(performance.now() - t0);
            }
            const points = Float64Array.from(fine.palette), weights = Float64Array.from(fine.weights);
            const r = (rows[`${k}/${detail}`] ??= { swatches: [], js: [], wasm: [], diff: [] });
            r.swatches.push(median(t.swatches)); r.js.push(median(t.js)); r.wasm.push(median(t.wasm));
            r.diff.push(error(points, weights, wasmOut, n) / error(points, weights, jsOut, n) - 1);
        }
    }
    console.error(image.name);
}
console.log('Kodak, RGB, 10 rounds at most. ms: median over photos. same: largest relative difference in error, WASM loop against JS loop.\n');
console.log(`Clustering (buildClustering, for scale): ${median(clusterMs).toFixed(1)} ms median per photo.\n`);
console.log('| k | detail | swatches ms | JS loop ms | WASM loop ms | JS / WASM | same |');
console.log('|---|---|---|---|---|---|---|');
for (const k of KS) {
    for (const detail of DETAILS) {
        const r = rows[`${k}/${detail}`];
        const js = median(r.js), wa = median(r.wasm);
        console.log(`| ${k} | ${detail === Infinity ? 'every colour' : detail} | ${median(r.swatches).toFixed(1)} | ${js.toFixed(1)} | ${wa.toFixed(1)} | ${(js / wa).toFixed(1)}x | ${(Math.max(...r.diff.map(Math.abs)) * 100).toFixed(3)}% |`);
    }
}
