// Mapping a large image in strips with quantizeWithPalette (what docs/performance.md advises for one too large for a
// call), against one call over the whole image: pixels that differ, per dither method, and where they are.
//   node bench/spikes/very-large/strips.mjs <kind> <width> <height> <rows per strip>
import { loadTiles, makeImage, dist } from './lib.mjs';

const [kind, w, h, r] = process.argv.slice(2);
const width = Number(w), height = Number(h), rows = Number(r);
await loadTiles();
const l = await dist();
const image = makeImage(kind, width, height);
const palette = await l.buildPalette(image, 16, { precision: 6 });
for (const dither of [false, 'floyd-steinberg', 'atkinson', 'ordered']) {
    const whole = (await l.quantizeWithPalette(image, palette, { dither, width })).data;
    let differ = 0, nearSeam = 0, maxRow = 0;
    for (let y = 0; y < height; y += rows) {
        const hh = Math.min(rows, height - y), strip = { data: image.data.subarray(4 * y * width, 4 * (y + hh) * width), format: 'rgba', width, height: hh };
        const out = (await l.quantizeWithPalette(strip, palette, { dither, width })).data;
        for (let i = 0; i < out.length; i += 4) {
            if (out[i] !== whole[4 * y * width + i] || out[i + 1] !== whole[4 * y * width + i + 1] || out[i + 2] !== whole[4 * y * width + i + 2]) {
                differ++; const row = Math.floor(i / 4 / width); maxRow = Math.max(maxRow, row); if (row < 8) {nearSeam++;}
            }
        }
    }
    console.log(`${kind} ${width}x${height}, strips of ${rows} rows, ${dither || 'no dither'}: ${differ} pixels differ (${(100 * differ / (width * height)).toFixed(3)}%), ${differ ? `${(100 * nearSeam / differ).toFixed(0)}% of them in a strip's first 8 rows, deepest ${maxRow} rows in` : ''}`);
}
