// The recipe's colour-space traps, on an OKLab clustering of the Kodak photos. Every palette is mapped with the
// library's own quantizeWithPalette (a Palette in its own space, plain bytes in RGB), and scored by mean ΔE2000 and PSNR.
//   cut:                  clustering.getPalette(k)
//   refined in OKLab:     the recipe as written (refines in the clustering's space, returns a tagged Palette)
//   refined in RGB:       the recipe with its space forced to RGB (a user who copies an RGB-only version)
//   OKLab, untagged:      the recipe's bytes passed as a plain Uint8Array, so they are matched in RGB
// Usage: node bench/spikes/lloyd/oklab.mjs > bench/spikes/lloyd/results-oklab.txt
import { buildClustering, quantizeWithPalette } from '../../../dist/index.mjs';
import { loadImages } from '../../lib/images.js';
import { measure } from '../../lib/metrics.js';
import { refinePalette } from './refine-palette.mjs';

const KS = [16, 64, 256];
const sums = {};
let count = 0;
for await (const image of loadImages(['kodak'])) {
    const input = { data: image.rgba, format: 'rgba', width: image.width, height: image.height };
    const clustering = await buildClustering(input, { colorSpace: 'oklab' });
    for (const k of KS) {
        const okl = await refinePalette(clustering, k);
        const palettes = {
            'cut': await clustering.getPalette(k),
            'refined in OKLab': okl,
            'refined in RGB': await refinePalette(clustering, k, { space: 'rgb' }),
            'OKLab, untagged': Uint8Array.from(okl),
        };
        for (const [label, palette] of Object.entries(palettes)) {
            const out = (await quantizeWithPalette(input, palette)).data;
            const m = measure(image.rgba, out);
            const s = (sums[`${k}/${label}`] ??= { psnr: 0, deltaE: 0 });
            s.psnr += m.psnr; s.deltaE += m.deltaE;
        }
    }
    count++;
    console.error(image.name);
}
console.log(`OKLab clustering, ${count} Kodak photos, mapped by quantizeWithPalette. Means over photos.\n`);
console.log('| k | palette | PSNR dB | ΔE2000 |');
console.log('|---|---|---|---|');
for (const k of KS) {
    for (const label of ['cut', 'refined in OKLab', 'refined in RGB', 'OKLab, untagged']) {
        const s = sums[`${k}/${label}`];
        console.log(`| ${k} | ${label} | ${(s.psnr / count).toFixed(2)} | ${(s.deltaE / count).toFixed(3)} |`);
    }
}
