// Raw RGBA test images in data/ (gitignored): three Kodak photos as they are, and a 4 x 6 mosaic of all 24 (3072 x 3072,
// 9.4 MP), which stands in for the large photos of the chain spike (bench/spikes/chain-search: not in the repo).
// Usage: node bench/spikes/perf-5/make-data.mjs
import { mkdirSync, writeFileSync } from 'fs';
import { ensureImage, getImageRgba, KODAK_IMAGES } from '../../../fixtures/kodak.js';

const dir = new URL('./data/', import.meta.url).pathname;
mkdirSync(dir, { recursive: true });
const meta = {};
const mosaic = new Uint8Array(3072 * 3072 * 4);
for (const [n, image] of KODAK_IMAGES.entries()) {
    const { rgba, width, height } = await getImageRgba(await ensureImage(image));
    if (['kodim23', 'kodim03', 'kodim14'].includes(image.name)) {
        writeFileSync(`${dir}${image.name}.rgba`, rgba);
        meta[image.name] = { width, height };
    }
    // Portrait photos are cropped to 768 x 512 from their top-left corner.
    const x0 = (n % 4) * 768, y0 = Math.floor(n / 4) * 512;
    for (let y = 0; y < 512; y++) {
        for (let x = 0; x < 768; x++) {
            const s = (Math.min(y, height - 1) * width + Math.min(x, width - 1)) * 4, d = ((y0 + y) * 3072 + x0 + x) * 4;
            mosaic.set(rgba.subarray(s, s + 4), d);
        }
    }
}
writeFileSync(`${dir}mosaic.rgba`, mosaic);
meta.mosaic = { width: 3072, height: 3072 };
writeFileSync(`${dir}images.json`, JSON.stringify(meta, null, 1));
console.log(meta);
