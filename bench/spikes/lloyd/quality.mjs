// Ward's cut against the recipe (refine-palette.mjs), RGB clustering, on the Kodak photos and the synthetic set.
// Every palette is scored with the bench's one nearest-colour mapping (bench/lib/metrics.js), as in bench/COMPARISON.md.
// Wu (image-q) and libimagequant palettes are scored the same way, to count where they beat each.
// Usage: node bench/spikes/lloyd/quality.mjs > bench/spikes/lloyd/results-quality.txt
import { buildClustering } from '../../../dist/index.mjs';
import { loadImages } from '../../lib/images.js';
import { mapToPalette, measure } from '../../lib/metrics.js';
import { imageQ, libimagequant } from '../../lib/quantizers.js';
import { refinePalette } from './refine-palette.mjs';

const KS = [16, 64, 256];
const variants = { 'Ward cut': null, 'refined, detail 16': { detail: 16 }, 'refined, detail 64': { detail: 64 }, 'refined, every colour': { detail: Infinity } };
const others = [imageQ('wuquant'), libimagequant()];
for (const o of others) {await o.init?.();}
const median = (a) => [...a].sort((x, y) => x - y)[a.length >> 1];
const gmean = (a) => Math.exp(a.reduce((s, x) => s + Math.log(x), 0) / a.length);
const rows = {};   // set/k/variant -> [{name, mse, psnr, deltaE, ms}]
const add = (key, v) => (rows[key] ??= []).push(v);

for await (const image of loadImages(['kodak', 'synthetic'])) {
    const input = { data: image.rgba, format: 'rgba', width: image.width, height: image.height };
    let t = performance.now();
    const clustering = await buildClustering(input);
    const clusterMs = performance.now() - t;
    const line = [`${image.name}: cluster ${clusterMs.toFixed(0)} ms`];
    for (const k of KS) {
        const base = {};
        for (const [label, options] of Object.entries(variants)) {
            const times = [];
            let palette;
            for (let run = 0; run < 3; run++) {
                t = performance.now();
                palette = options ? await refinePalette(clustering, k, options) : await clustering.getPalette(k);
                times.push(performance.now() - t);
            }
            const m = measure(image.rgba, mapToPalette(image.rgba, palette));
            add(`${image.set}/${k}/${label}`, { name: image.name, ...m, ms: median(times) });
            base[label] = m.mse;
        }
        for (const o of others) {
            t = performance.now();
            const palette = o.palette(image, k);
            const ms = performance.now() - t;
            add(`${image.set}/${k}/${o.name}`, { name: image.name, ...measure(image.rgba, mapToPalette(image.rgba, palette)), ms });
        }
        line.push(`k${k} ${((base['refined, detail 64'] / base['Ward cut'] - 1) * 100).toFixed(1)}%`);
    }
    console.error(line.join('  '));
}

console.log('MSE ratio: geometric mean over images of MSE / Ward cut MSE (below 1 is better). Worst: the image where it gained least.');
console.log('Wins: images where the row beats Ward cut / beats refined (detail 64) on MSE. ms: median per image (3 runs for ours).\n');
for (const set of ['kodak', 'synthetic']) {
    for (const k of KS) {
        const ward = rows[`${set}/${k}/Ward cut`], refined = rows[`${set}/${k}/refined, detail 64`];
        console.log(`${set}, k = ${k}`);
        console.log('| palette | PSNR dB | ΔE2000 | MSE ratio | worst | beats Ward | beats refined | ms |');
        console.log('|---|---|---|---|---|---|---|---|');
        for (const label of [...Object.keys(variants), ...others.map((o) => o.name)]) {
            const r = rows[`${set}/${k}/${label}`];
            const ratios = r.map((x, i) => x.mse / ward[i].mse);
            const mean = (f) => r.reduce((s, x) => s + f(x), 0) / r.length;
            const beats = (ref) => r.filter((x, i) => x.mse < ref[i].mse).length;
            console.log(`| ${label} | ${mean((x) => x.psnr).toFixed(2)} | ${mean((x) => x.deltaE).toFixed(3)} | ${gmean(ratios).toFixed(4)} | ${Math.max(...ratios).toFixed(4)} | ${beats(ward)}/${r.length} | ${beats(refined)}/${r.length} | ${median(r.map((x) => x.ms)).toFixed(1)} |`);
        }
        console.log();
    }
}
