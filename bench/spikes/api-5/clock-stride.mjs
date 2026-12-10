// Reading the clock less often in the merge loop (5.0 review, D3): the shipped build against this tree's, loaded side by
// side in one headless Chromium page and alternated call by call: one-shot (this tree's; the one-shot path never reads
// the clock, so it is the same code in both), sliced with the shipped clock reads (every 4 iterations), sliced with the
// adaptive stride. Sliced means an unaborted signal, as in 4.x. Median of 9 (7 at 2.5 MP, 5 at 10.7 MP).
//   npm run build:wasm on master into build/dist-before (see results), then:
//   CHROMIUM_PATH=... node bench/spikes/api-5/clock-stride.mjs > bench/spikes/api-5/results-clock-stride.txt
import { chromium } from 'playwright-core';
import { readFileSync, existsSync, rmSync, mkdirSync, cpSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { KODAK_IMAGES, ensureImage } from '../../../fixtures/kodak.js';

const root = fileURLToPath(new URL('../../../', import.meta.url));
rmSync(`${root}build/clock-stride`, { recursive: true, force: true });
mkdirSync(`${root}build/clock-stride`, { recursive: true });
cpSync(`${root}${process.env.BEFORE || 'build/dist-before'}`, `${root}build/clock-stride/before`, { recursive: true });
cpSync(`${root}dist`, `${root}build/clock-stride/after`, { recursive: true });
await ensureImage(KODAK_IMAGES[22]);
const browser = await chromium.launch(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {});
const page = await browser.newPage();
const types = { js: 'text/javascript', mjs: 'text/javascript', wasm: 'application/wasm', png: 'image/png' };
await page.route('http://bench.local/**', (route) => {
    const path = root + new URL(route.request().url()).pathname.slice(1);
    if (!existsSync(path)) {return route.fulfill({ status: 404 });}
    return route.fulfill({ body: readFileSync(path), contentType: types[path.split('.').pop()] || 'application/octet-stream' });
});
await page.route('http://bench.local/', (route) => route.fulfill({ body: '<!DOCTYPE html><title>bench</title>', contentType: 'text/html' }));
await page.goto('http://bench.local/');
console.log(`${await page.evaluate(() => navigator.userAgent.match(/Chrome\/[\d.]+/)[0])}, ${new Date().toISOString().slice(0, 10)}`);
const lines = await page.evaluate(async () => {
    const before = await import('/build/clock-stride/before/index.mjs');
    const after = await import('/build/clock-stride/after/index.mjs');
    const bitmap = await createImageBitmap(await (await fetch('/fixtures/images/kodim23.png')).blob());
    const imageAt = (w, h) => {const c = new OffscreenCanvas(w, h).getContext('2d'); c.drawImage(bitmap, 0, 0, w, h); return c.getImageData(0, 0, w, h);};
    const median = (a) => [...a].sort((x, y) => x - y)[a.length >> 1];
    const out = ['size        call                        one-shot   sliced, shipped   sliced, adaptive'];
    for (const [w, h, runs] of [[768, 512, 9], [1920, 1280, 7], [4000, 2667, 5]]) {
        const image = imageAt(w, h);
        const palette = await after.buildPalette(image, 16);
        for (const [name, call] of [
            ['buildClustering', (ac, o) => ac.buildClustering(image, o)],
            ['buildClustering precision 6', (ac, o) => ac.buildClustering(image, { precision: 6, ...o })],
            ['quantize(image, 16)', (ac, o) => ac.quantize(image, 16, o)],
            ['quantize(image, palette)', (ac, o) => ac.quantize(image, palette, { dither: true, ...o })],
        ]) {
            const t = [[], [], []];
            for (let r = 0; r <= runs; r++) {
                const forms = [() => call(after, {}), () => call(before, { signal: new AbortController().signal }), () => call(after, { signal: new AbortController().signal })];
                for (let f = 0; f < 3; f++) {
                    const s = performance.now(); await forms[(f + r) % 3](); const took = performance.now() - s;
                    if (r > 0) {t[(f + r) % 3].push(took);}
                }
            }
            const [one, shipped, adaptive] = t.map(median);
            const pct = (x) => `${(100 * (x / one - 1)).toFixed(1)}%`;
            out.push(`${`${w}x${h}`.padEnd(11)} ${name.padEnd(27)} ${one.toFixed(1).padStart(8)} ms ${shipped.toFixed(1).padStart(8)} ms ${pct(shipped).padStart(6)} ${adaptive.toFixed(1).padStart(8)} ms ${pct(adaptive).padStart(6)}`);
        }
    }
    return out;
});
console.log(lines.join('\n'));
await browser.close();
