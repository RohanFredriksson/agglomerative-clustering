// Measures the recipe (recipe.js) against one direct buildClustering, and the downscale-first recipe.
//   node bench/spikes/very-large/recipe.mjs exact <kind> <width> <height> [p6|oklab]   recipe vs direct, same palettes?
//   node bench/spikes/very-large/recipe.mjs over  <kind> <width> <height>              recipe alone, from strips
//   node bench/spikes/very-large/recipe.mjs down  <kind> <width> <height>              downscaled palettes vs exact
import { loadTiles, makeImage, strips, dist, rss, colours } from './lib.mjs';
import { clusterRows } from './recipe.js';

const [mode, kind, w, h, opt] = process.argv.slice(2);
const width = Number(w), height = Number(h);
const options = opt === 'p6' ? { precision: 6 } : opt === 'oklab' ? { colorSpace: 'oklab' } : {};
await loadTiles();
const l = await dist();
const label = `${mode} ${kind} ${width}x${height} (${(width * height / 1e6).toFixed(0)} MP)${opt ? ' ' + opt : ''}`;
const ks = [4, 16, 64, 256];
const sec = (t) => `${((performance.now() - t) / 1000).toFixed(1)} s`;
const rowsOf = function* (kind, width, height) {for (const { image } of strips(kind, width, height)) {yield image.data;}};

// Mean squared error (per channel, RGB, alpha-weighted for 'alpha') of mapping the whole image to `palette`, in strips.
const mse = async (palette) => {
    let sum = 0, weight = 0;
    for (const { image } of strips(kind, width, height)) {
        const out = (await l.quantizeWithPalette(image, palette)).data, d = image.data;
        for (let i = 0; i < d.length; i += 4) {
            const a = d[i + 3];
            sum += a * ((d[i] - out[i]) ** 2 + (d[i + 1] - out[i + 1]) ** 2 + (d[i + 2] - out[i + 2]) ** 2);
            weight += 3 * a;
        }
    }
    return sum / weight;
};
const same = (a, b) => a.length === b.length && a.every((v, i) => v === b[i]);
const asSet = (p) => { const s = []; for (let i = 0; i < p.length; i += 3) {s.push((p[i] << 16) | (p[i + 1] << 8) | p[i + 2]);} return s.sort((x, y) => x - y); };

if (mode === 'exact') {
    let t = performance.now();
    const direct = await l.buildClustering(makeImage(kind, width, height), options);
    const tDirect = sec(t);
    t = performance.now();
    const recipe = await clusterRows(rowsOf(kind, width, height), options);
    const tRecipe = sec(t);
    console.log(`${label}: direct ${tDirect} (image made beforehand), recipe ${tRecipe} (making the rows included), ${colours(direct)} / ${colours(recipe)} colours, ${rss()}`);
    let identical = 0; const diff = [];
    for (let k = 2; k <= 256; k++) {
        const a = await direct.getPalette(k), b = await recipe.getPalette(k);
        if (same(asSet(a), asSet(b))) {identical++; continue;}
        diff.push((await mse(b)) / (await mse(a)) - 1);
    }
    console.log(`  k = 2..256: ${identical} of 255 palettes identical to direct`);
    if (diff.length) {
        const r = diff.sort((x, y) => x - y), mean = r.reduce((s, x) => s + x, 0) / r.length;
        console.log(`  where they differ, recipe MSE against direct: mean ${(100 * mean).toFixed(2)}%, from ${(100 * r[0]).toFixed(2)}% to ${(100 * r[r.length - 1]).toFixed(2)}%`);
    }
} else if (mode === 'over') {
    const t = performance.now();
    const c = await clusterRows(rowsOf(kind, width, height), options);
    console.log(`${label}: recipe ok, ${colours(c)} colours, ${sec(t)} (making the rows included), ${rss()}`);
    for (const k of [16, 256]) {const tm = performance.now(); const m = await mse(await c.getPalette(k)); console.log(`  k=${k}: MSE ${m.toFixed(3)}, mapped in strips in ${sec(tm)}`);}
} else if (mode === 'down') {
    // Exact palettes through the recipe (identical to direct where both run), against palettes of box-downscaled copies.
    const exact = await clusterRows(rowsOf(kind, width, height), options);
    const exactP = {};
    for (const k of ks) {exactP[k] = await exact.getPalette(k);}
    const line = [];
    for (const k of ks) {line.push(`k=${k} ${(await mse(exactP[k])).toFixed(3)}`);}
    console.log(`${label}: exact palette MSE ${line.join(', ')}`);
    for (const target of [0.25, 1, 4, 16]) {
        const f = Math.max(1, Math.round(Math.sqrt(width * height / (target * 1e6))));
        const dw = Math.floor(width / f), dh = Math.floor(height / f), small = new Uint8Array(dw * dh * 4);
        const acc = new Float64Array(dw * 4);
        let row = 0;
        for (const { y, image } of strips(kind, width, height, 8 * f)) {
            for (let yy = 0; yy < image.height; yy++) {
                const sy = y + yy, dy = Math.floor(sy / f);
                if (dy >= dh) {break;}
                for (let dx = 0; dx < dw; dx++) {for (let x = dx * f; x < dx * f + f; x++) {const s = 4 * (yy * width + x); for (let c = 0; c < 4; c++) {acc[4 * dx + c] += image.data[s + c];}}}
                if (sy % f === f - 1) {for (let i = 0; i < acc.length; i++) {small[4 * dy * dw + i] = Math.round(acc[i] / (f * f));} acc.fill(0); row++;}
            }
        }
        const t = performance.now();
        const c = await l.buildClustering({ data: small, format: 'rgba', width: dw, height: dh }, options);
        const tc = sec(t);
        const parts = [];
        for (const k of ks) {const m = await mse(await c.getPalette(k)), e = await mse(exactP[k]); parts.push(`k=${k} ${m.toFixed(3)} (${(100 * (m / e - 1)).toFixed(1)}%)`);}
        console.log(`  downscaled ${f}x to ${dw}x${dh} (${(dw * dh / 1e6).toFixed(2)} MP), clustered in ${tc}: MSE ${parts.join(', ')}`);
    }
}
