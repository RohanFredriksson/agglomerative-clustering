// The library's own weight shift (partly transparent images whose summed alpha passes 2^31 - 1, in 1/255 of a pixel)
// against an exact reference. B is A repeated `times` times, so its exact weights are A's times `times`: Ward's choices
// don't change under a common factor (centroids are weighted means), so A's clustering is the exact one for B.
//   node bench/spikes/very-large/shift.mjs <width> <height> <times>   (kind 'alpha')
import { loadTiles, makeImage, dist } from './lib.mjs';

const [w, h, n] = process.argv.slice(2).map(Number);
await loadTiles();
const l = await dist();
const a = makeImage('alpha', w, h);
const b = new Uint8Array(a.data.length * n);
for (let i = 0; i < n; i++) {b.set(a.data, i * a.data.length);}
const ca = await l.buildClustering(a), cb = await l.buildClustering({ data: b, format: 'rgba', width: w, height: h * n });
const ia = await ca.getClusteringInfo(), ib = await cb.getClusteringInfo();
const shiftOf = (c) => c[7];
let alpha = 0; for (let i = 3; i < a.data.length; i += 4) {alpha += a.data[i];}
console.log(`A ${w}x${h} (${(w * h / 1e6).toFixed(1)} MP, summed alpha ${(alpha / 2 ** 31).toFixed(2)} x 2^31, shift ${shiftOf(ca)}); B = A x ${n} (${(w * h * n / 1e6).toFixed(1)} MP, shift ${shiftOf(cb)})`);
const mse = async (img, p) => {
    const out = (await l.quantizeWithPalette(img, p)).data, d = img.data; let s = 0, wt = 0;
    for (let i = 0; i < d.length; i += 4) {const q = d[i + 3]; s += q * ((d[i] - out[i]) ** 2 + (d[i + 1] - out[i + 1]) ** 2 + (d[i + 2] - out[i + 2]) ** 2); wt += 3 * q;}
    return s / wt;
};
let identical = 0, total = 0; const worse = [];
for (let k = 2; k <= 256; k++) {
    const pa = await ca.getPalette(k), pb = await cb.getPalette(k);
    total++;
    if (pa.length === pb.length && pa.every((v, i) => v === pb[i])) {identical++; continue;}
    worse.push([k, (await mse(a, pb)) / (await mse(a, pa)) - 1]);
}
console.log(`k = 2..256: ${identical} of ${total} palettes identical to the exact one`);
if (worse.length) {
    const r = worse.map(([, x]) => x).sort((x, y) => x - y), mean = r.reduce((s, x) => s + x, 0) / r.length;
    console.log(`  where they differ, MSE against exact: mean ${(100 * mean).toFixed(2)}%, from ${(100 * r[0]).toFixed(2)}% to ${(100 * r[r.length - 1]).toFixed(2)}%; first differing k = ${worse[0][0]}`);
}
