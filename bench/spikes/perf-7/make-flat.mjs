// A flat, graphic-like image for the scan's run test: kodim23 mapped to 64 colours without dithering, so neighbouring
// pixels are often exactly the same colour. Writes data/flat.rgba and adds it to a copy of images.json in data/.
// Usage: node make-flat.mjs (after npm run build and perf-5's make-data.mjs)
import { readFileSync, writeFileSync, rmSync } from 'fs';
import { quantize } from '../../../dist/index.mjs';
const here = new URL('./data/', import.meta.url);
const meta = JSON.parse(readFileSync(new URL('images.json', here), 'utf8'));
const raw = readFileSync(new URL('kodim23.rgba', here));
const { width, height } = meta.kodim23;
const out = await quantize({ data: new Uint8Array(raw), format: 'rgba', width, height }, 64);
writeFileSync(new URL('flat.rgba', here), out.data);
meta.flat = { width, height };
rmSync(new URL('images.json', here));
writeFileSync(new URL('images.json', here), JSON.stringify(meta, null, 1));
let same = 0;
for (let i = 4; i < out.data.length; i += 4) {if (out.data[i] === out.data[i - 4] && out.data[i + 1] === out.data[i - 3] && out.data[i + 2] === out.data[i - 2]) {same++;}}
console.log(`flat: ${width}x${height}, ${(100 * same / (width * height)).toFixed(1)}% of pixels the same colour as the one before`);
