// The recipe under test, as a user would copy it: cluster an image of any size from its rows, holding only the rows
// at hand. It counts every colour's weight (alpha, as `alpha: 'weight'` does) in first-seen order, then clusters a
// small image that carries the same weights: each colour as whole opaque pixels plus one partly transparent pixel for
// the rest, scaled so the total fits the library's 32-bit weight count. Pass the options for the clustering; not
// `transparent` (apply a cutoff while counting) or `alpha` (with `alpha: 'ignore'`, count 255 for every pixel).
import { buildClustering } from '../../../dist/index.mjs';

export async function clusterRows(rows, options) {
    const weight = new Float64Array(1 << 24);  // summed alpha per colour (128 MB)
    const order = new Uint32Array(1 << 24);    // the colours in first-seen order (64 MB)
    let n = 0, total = 0;
    for await (const data of rows) {           // RGBA bytes, whole pixels
        for (let i = 0; i < data.length; i += 4) {
            const a = data[i + 3];
            if (a === 0) {continue;}
            const key = (data[i] << 16) | (data[i + 1] << 8) | data[i + 2];
            if (weight[key] === 0) {order[n++] = key;}
            weight[key] += a;
            total += a;
        }
    }
    // The library adds weights in 1/255 of a pixel and halves them all above 2^31 - 1: keep under that.
    const scale = Math.min(1, (2 ** 31 - 1 - n) / total);
    let pixels = 0;
    const units = new Float64Array(n);
    for (let j = 0; j < n; j++) {units[j] = Math.max(1, Math.round(weight[order[j]] * scale)); pixels += Math.ceil(units[j] / 255);}
    const data = new Uint8Array(pixels * 4);
    for (let j = 0, p = 0; j < n; j++) {
        const key = order[j];
        for (let left = units[j]; left > 0; left -= 255, p += 4) {
            data[p] = key >>> 16; data[p + 1] = (key >>> 8) & 255; data[p + 2] = key & 255; data[p + 3] = Math.min(255, left);
        }
    }
    return buildClustering({ data, format: 'rgba', width: pixels, height: 1 }, options);
}
