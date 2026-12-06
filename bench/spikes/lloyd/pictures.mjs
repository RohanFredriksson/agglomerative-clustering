// Side-by-side pictures: original, Ward cut, refined (refine-palette.mjs), RGB, mapped by the library's own
// quantizeWithPalette, undithered and with dither: true. For each photo and k, one sheet with two crops, chosen on the
// undithered output: where refinement lowers the squared error most, and where it raises it most (so the sheet shows
// its worst place too). Crops are 256x192, drawn at 2x with no smoothing. Labels give whole-image MSE and mean ΔE2000.
// Also one full-frame sheet per photo at k = 16, undithered.
// Usage: node bench/spikes/lloyd/pictures.mjs   (writes bench/spikes/lloyd/pictures/, gitignored)
import { createCanvas, ImageData } from 'canvas';
import { mkdirSync } from 'fs';
import { writeFile } from 'fs/promises';
import { buildClustering, quantizeWithPalette } from '../../../dist/index.mjs';
import { ensureImage, getImageRgba, KODAK_IMAGES } from '../../../fixtures/kodak.js';
import { mse, meanDeltaE } from '../../lib/metrics.js';
import { refinePalette } from './refine-palette.mjs';

const PHOTOS = ['kodim23', 'kodim22', 'kodim21', 'kodim11'], KS = [16, 32];
const CW = 256, CH = 192, ZOOM = 2, LABEL = 22;
const out = new URL('./pictures/', import.meta.url).pathname;
mkdirSync(out, { recursive: true });

// The window (stepping by 16) whose summed error difference is largest (sign = 1) or smallest (sign = -1).
function window(diff, width, height, sign) {
    const sat = new Float64Array((width + 1) * (height + 1));
    for (let y = 0; y < height; y++) {
        for (let x = 0; x < width; x++) {
            sat[(y + 1) * (width + 1) + x + 1] = diff[y * width + x] + sat[y * (width + 1) + x + 1] + sat[(y + 1) * (width + 1) + x] - sat[y * (width + 1) + x];
        }
    }
    let best = -Infinity, at = [0, 0];
    for (let y = 0; y + CH <= height; y += 16) {
        for (let x = 0; x + CW <= width; x += 16) {
            const s = sign * (sat[(y + CH) * (width + 1) + x + CW] - sat[y * (width + 1) + x + CW] - sat[(y + CH) * (width + 1) + x] + sat[y * (width + 1) + x]);
            if (s > best) {best = s; at = [x, y];}
        }
    }
    return at;
}

const errorMap = (a, b) => {
    const e = new Float64Array(a.length / 4);
    for (let i = 0; i < e.length; i++) {e[i] = (a[i * 4] - b[i * 4]) ** 2 + (a[i * 4 + 1] - b[i * 4 + 1]) ** 2 + (a[i * 4 + 2] - b[i * 4 + 2]) ** 2;}
    return e;
};

function drawPanel(ctx, rgba, width, [sx, sy, w, h], dx, dy, scale, label) {
    const tile = createCanvas(w, h), tctx = tile.getContext('2d'), data = new Uint8ClampedArray(w * h * 4);
    for (let y = 0; y < h; y++) {data.set(rgba.subarray(((sy + y) * width + sx) * 4, ((sy + y) * width + sx + w) * 4), y * w * 4);}
    tctx.putImageData(new ImageData(data, w, h), 0, 0);
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(tile, 0, 0, w, h, dx, dy + LABEL, w * scale, h * scale);
    ctx.fillStyle = '#000'; ctx.font = '14px sans-serif'; ctx.fillText(label, dx + 4, dy + 16);
}

const summary = [];
for (const name of PHOTOS) {
    const path = await ensureImage(KODAK_IMAGES.find((i) => i.name === name));
    const { rgba, width, height } = await getImageRgba(path);
    const input = { data: rgba, format: 'rgba', width, height };
    const clustering = await buildClustering(input);
    const outputs = {};
    for (const k of KS) {
        const palettes = { cut: await clustering.getPalette(k), refined: await refinePalette(clustering, k) };
        for (const [kind, palette] of Object.entries(palettes)) {
            for (const dither of [false, true]) {
                const data = (await quantizeWithPalette(input, palette, dither ? { dither: true, width } : {})).data;
                const m = mse(rgba, data), de = meanDeltaE(rgba, data);
                outputs[`${k}/${kind}/${dither}`] = { data, label: `${kind}, k ${k}${dither ? ', dithered' : ''}: MSE ${m.toFixed(1)}, ΔE ${de.toFixed(2)}` };
                summary.push(`${name} k=${k} ${kind}${dither ? ' dithered' : ''}: MSE ${m.toFixed(2)}, ΔE2000 ${de.toFixed(3)}`);
            }
        }
        const refinedError = errorMap(rgba, outputs[`${k}/refined/false`].data);
        const diff = errorMap(rgba, outputs[`${k}/cut/false`].data).map((v, i) => v - refinedError[i]);
        const crops = { 'where refinement gains most': window(diff, width, height, 1), 'where it loses most': window(diff, width, height, -1) };
        const pw = CW * ZOOM, ph = CH * ZOOM + LABEL, rows = 4, head = 28;
        const canvas = createCanvas(pw * 3, rows * (ph + head)), ctx = canvas.getContext('2d');
        ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, canvas.width, canvas.height);
        let row = 0;
        for (const [title, [x, y]] of Object.entries(crops)) {
            for (const dither of [false, true]) {
                const top = row * (ph + head);
                ctx.fillStyle = '#333'; ctx.font = 'bold 16px sans-serif';
                ctx.fillText(`${name}, crop at (${x}, ${y}) ${title}${dither ? ', dithered' : ', no dither'}`, 4, top + 20);
                const rect = [x, y, CW, CH];
                drawPanel(ctx, rgba, width, rect, 0, top + head, ZOOM, 'original');
                drawPanel(ctx, outputs[`${k}/cut/${dither}`].data, width, rect, pw, top + head, ZOOM, outputs[`${k}/cut/${dither}`].label);
                drawPanel(ctx, outputs[`${k}/refined/${dither}`].data, width, rect, pw * 2, top + head, ZOOM, outputs[`${k}/refined/${dither}`].label);
                row++;
            }
        }
        await writeFile(`${out}${name}-k${k}.png`, canvas.toBuffer('image/png'));
    }
    const full = createCanvas(width * 3, height + LABEL), fctx = full.getContext('2d');
    fctx.fillStyle = '#fff'; fctx.fillRect(0, 0, full.width, full.height);
    drawPanel(fctx, rgba, width, [0, 0, width, height], 0, 0, 1, `${name} original`);
    drawPanel(fctx, outputs['16/cut/false'].data, width, [0, 0, width, height], width, 0, 1, outputs['16/cut/false'].label);
    drawPanel(fctx, outputs['16/refined/false'].data, width, [0, 0, width, height], width * 2, 0, 1, outputs['16/refined/false'].label);
    await writeFile(`${out}${name}-k16-full.png`, full.toBuffer('image/png'));
    console.error(name);
}
console.log(summary.join('\n'));
