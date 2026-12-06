// Can a nested palette sequence (one tree, so palettes still nest and cuts stay instant) beat Ward's cut?
// Two trees, both built over the clustering's leaves (every distinct colour with its pixel count, from getSwatches):
//   top-down:  repeatedly split the cluster whose split lowers the error most; each split is the best cut along the
//              cluster's principal axis, then 2-means between the two halves (moves colours only between them).
//   polished:  replay Ward's own splits in split order, each seeded with Ward's membership (read from the clustering's
//              records), then 2-means between the two halves. With 0 rounds it reproduces Ward's cut (a sanity check).
// Errors are measured on the leaves (the exact colour histogram at full precision). RGB, Kodak photos.
// Usage: node bench/spikes/lloyd/nested.mjs > bench/spikes/lloyd/results-nested.txt
import { buildClustering } from '../../../dist/index.mjs';
import { loadImages } from '../../lib/images.js';

const KS = [16, 64, 256], TOP = 256, ROUNDS = 10;
let C, W;

const near = (pal, k, r, g, b) => {
    let best = Infinity;
    for (let j = 0; j < k; j++) {const d = (r - pal[j * 3]) ** 2 + (g - pal[j * 3 + 1]) ** 2 + (b - pal[j * 3 + 2]) ** 2; if (d < best) {best = d;}}
    return best;
};
const sse = (p) => {let s = 0; for (let i = 0; i < W.length; i++) {s += W[i] * near(p, p.length / 3, C[i * 3], C[i * 3 + 1], C[i * 3 + 2]);} return s;};
const mean = (idx) => {
    let w = 0, r = 0, g = 0, b = 0;
    for (const i of idx) {w += W[i]; r += W[i] * C[i * 3]; g += W[i] * C[i * 3 + 1]; b += W[i] * C[i * 3 + 2];}
    return [r / w, g / w, b / w];
};
const stats = (idx) => {
    let w = 0, r = 0, g = 0, b = 0, q = 0;
    for (const i of idx) {const x = W[i]; w += x; r += x * C[i * 3]; g += x * C[i * 3 + 1]; b += x * C[i * 3 + 2]; q += x * (C[i * 3] ** 2 + C[i * 3 + 1] ** 2 + C[i * 3 + 2] ** 2);}
    return { w, m: [r / w, g / w, b / w], sse: q - (r * r + g * g + b * b) / w };
};
const toPalette = (members) => Uint8Array.from(members.flatMap((m) => mean(m).map(Math.round)));

// 2-means between two halves of one cluster, starting from A and B.
function twoMeans(idx, A, B, rounds) {
    for (let t = 0; t < rounds && A.length && B.length; t++) {
        const a = mean(A), b = mean(B), nA = [], nB = [];
        for (const i of idx) {
            const da = (C[i * 3] - a[0]) ** 2 + (C[i * 3 + 1] - a[1]) ** 2 + (C[i * 3 + 2] - a[2]) ** 2;
            const db = (C[i * 3] - b[0]) ** 2 + (C[i * 3 + 1] - b[1]) ** 2 + (C[i * 3 + 2] - b[2]) ** 2;
            (db < da ? nB : nA).push(i);
        }
        if (!nA.length || !nB.length) {break;}
        A = nA; B = nB;
    }
    return [A, B];
}

function axisSplit(idx) {
    if (idx.length < 2) {return null;}
    const s = stats(idx);
    const cov = new Float64Array(9);
    for (const i of idx) {
        const d = [C[i * 3] - s.m[0], C[i * 3 + 1] - s.m[1], C[i * 3 + 2] - s.m[2]];
        for (let a = 0; a < 3; a++) {for (let b = 0; b < 3; b++) {cov[a * 3 + b] += W[i] * d[a] * d[b];}}
    }
    let v = [1, 1, 1];
    for (let t = 0; t < 30; t++) {
        const u = [0, 1, 2].map((a) => cov[a * 3] * v[0] + cov[a * 3 + 1] * v[1] + cov[a * 3 + 2] * v[2]);
        const n = Math.hypot(...u) || 1; v = u.map((x) => x / n);
    }
    const order = idx.map((i) => [C[i * 3] * v[0] + C[i * 3 + 1] * v[1] + C[i * 3 + 2] * v[2], i]).sort((a, b) => a[0] - b[0]).map((x) => x[1]);
    let w = 0, r = 0, g = 0, b = 0, best = -1, at = 1;
    for (let j = 0; j < order.length - 1; j++) {
        const i = order[j]; w += W[i]; r += W[i] * C[i * 3]; g += W[i] * C[i * 3 + 1]; b += W[i] * C[i * 3 + 2];
        const w2 = s.w - w;
        const dr = r / w - (s.m[0] * s.w - r) / w2, dg = g / w - (s.m[1] * s.w - g) / w2, db = b / w - (s.m[2] * s.w - b) / w2;
        const gain = w * w2 / s.w * (dr * dr + dg * dg + db * db);
        if (gain > best) {best = gain; at = j + 1;}
    }
    const [A, B] = twoMeans(idx, order.slice(0, at), order.slice(at), ROUNDS);
    return { A, B, gain: s.sse - stats(A).sse - stats(B).sse };
}

function topDown() {
    const all = [...W.keys()], clusters = [{ idx: all, split: axisSplit(all) }], palettes = {};
    while (clusters.length < TOP) {
        let bi = 0;
        clusters.forEach((c, i) => {if (c.split && c.split.gain > (clusters[bi].split?.gain ?? -1)) {bi = i;}});
        const { A, B } = clusters[bi].split;
        clusters[bi] = { idx: A, split: axisSplit(A) };
        clusters.push({ idx: B, split: axisSplit(B) });
        if (KS.includes(clusters.length)) {palettes[clusters.length] = toPalette(clusters.map((c) => c.idx));}
    }
    return palettes;
}

function polished(clustering, rounds) {
    const n = W.length, view = new DataView(clustering.buffer, clustering.byteOffset, clustering.byteLength);
    const headerLength = clustering[2], recordLength = clustering[3];
    const parentOf = (r) => view.getUint32(headerLength + 3 + r * recordLength + 9, true);
    // Leaf j (index j in split order) was created by record j-1, which split cluster parentOf(j-1).
    const up = new Int32Array(n);
    for (let j = 1; j < n; j++) {up[j] = parentOf(j - 1);}
    const inSubtree = Array.from({ length: TOP }, () => []);   // leaves under cluster c (c < TOP) in Ward's tree
    for (let j = 0; j < n; j++) {let x = j; while (x >= TOP) {x = up[x];} while (x > 0) {inSubtree[x].push(j); x = up[x];}}
    const mark = new Int32Array(n).fill(-1), members = [[...Array(n).keys()]], palettes = {};
    for (let r = 0; r < TOP - 1 && r < n - 1; r++) {
        const c = r + 1, parent = parentOf(r), idx = members[parent];
        for (const j of inSubtree[c]) {mark[j] = c;}
        let [A, B] = twoMeans(idx, idx.filter((j) => mark[j] !== c), idx.filter((j) => mark[j] === c), rounds);
        if (!B.length) {B = [A.pop()];}
        members[parent] = A; members.push(B);
        if (KS.includes(members.length)) {palettes[members.length] = toPalette(members);}
    }
    return palettes;
}

const results = {};
for await (const image of loadImages(['kodak'])) {
    const clustering = await buildClustering({ data: image.rgba, format: 'rgba', width: image.width, height: image.height });
    const leaves = await clustering.getSwatches(1 << 24);
    C = Float64Array.from(leaves.palette); W = Float64Array.from(leaves.weights);
    const trees = { 'top-down': topDown(), 'polished, 0 rounds (sanity: = Ward)': polished(clustering, 0), 'polished, 10 rounds': polished(clustering, ROUNDS) };
    for (const k of KS) {
        const ward = sse(await clustering.getPalette(k));
        for (const [label, palettes] of Object.entries(trees)) {(results[`${k}/${label}`] ??= []).push(sse(palettes[k]) / ward);}
    }
    console.error(image.name);
}
const gm = (a) => (Math.exp(a.reduce((s, x) => s + Math.log(x), 0) / a.length) - 1) * 100;
const pct = (x) => `${x >= 0 ? '+' : ''}${x.toFixed(1)}%`;
console.log('MSE against Ward\'s cut: geometric mean over the 24 Kodak photos (best photo, worst photo). Negative is better.\n');
console.log('| tree | k = 16 | k = 64 | k = 256 |');
console.log('|---|---|---|---|');
for (const label of ['top-down', 'polished, 0 rounds (sanity: = Ward)', 'polished, 10 rounds']) {
    console.log(`| ${label} | ${KS.map((k) => {const r = results[`${k}/${label}`]; return `${pct(gm(r))} (${pct(Math.min(...r) * 100 - 100)}, ${pct(Math.max(...r) * 100 - 100)})`;}).join(' | ')} |`);
}
