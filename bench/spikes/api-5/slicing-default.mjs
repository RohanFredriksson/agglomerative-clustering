// What slicing by default would cost on a browser main thread (5.0 review, finding D3): each call once as today
// (one-shot, blocking until done) and once sliced (an unaborted `signal`, which is what makes a call slice in 4.x), in
// headless Chromium through dist/, alternating. Reports the median total time and, for each form, the longest the
// main thread was blocked during the call (the largest gap in a setTimeout(0) chain running beside it).
// PROBE=0 leaves the setTimeout chain out, to check that it doesn't add to the sliced times (blocks then read 0).
//   CHROMIUM_PATH=... node bench/spikes/api-5/slicing-default.mjs > bench/spikes/api-5/results-slicing-default.txt
import { chromium } from 'playwright-core';
import { readFileSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { KODAK_IMAGES, ensureImage } from '../../../fixtures/kodak.js';

const root = fileURLToPath(new URL('../../../', import.meta.url));
await ensureImage(KODAK_IMAGES[22]);
const browser = await chromium.launch(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {});
const page = await browser.newPage();
const types = { js: 'text/javascript', mjs: 'text/javascript', wasm: 'application/wasm', png: 'image/png', html: 'text/html' };
await page.route('http://bench.local/**', (route) => {
    const path = root + new URL(route.request().url()).pathname.slice(1);
    if (!existsSync(path)) {return route.fulfill({ status: 404 });}
    return route.fulfill({ body: readFileSync(path), contentType: types[path.split('.').pop()] || 'application/octet-stream' });
});
await page.route('http://bench.local/', (route) => route.fulfill({ body: '<!DOCTYPE html><title>bench</title>', contentType: 'text/html' }));
await page.goto('http://bench.local/');
console.log(`${await page.evaluate(() => navigator.userAgent.match(/Chrome\/[\d.]+/)[0])}, ${new Date().toISOString().slice(0, 10)}`);

const results = await page.evaluate(async (probe) => {
    const ac = await import('/dist/index.mjs');
    const bitmap = await createImageBitmap(await (await fetch('/fixtures/images/kodim23.png')).blob());
    const imageAt = (width, height) => {
        const canvas = new OffscreenCanvas(width, height), ctx = canvas.getContext('2d');
        ctx.drawImage(bitmap, 0, 0, width, height);
        return ctx.getImageData(0, 0, width, height);
    };
    // The longest stretch the thread was blocked while `run` was pending.
    const timed = async (run) => {
        let last = performance.now(), worst = 0, going = true;
        const tick = () => {const now = performance.now(); worst = Math.max(worst, now - last); last = now; if (going) {setTimeout(tick, 0);}};
        if (probe) {setTimeout(tick, 0);}
        const t0 = performance.now();
        await run();
        const total = performance.now() - t0;
        going = false;
        worst = Math.max(worst, performance.now() - last);
        return { total, worst };
    };
    const median = (v) => [...v].sort((a, b) => a - b)[v.length >> 1];
    const out = [];
    for (const [width, height, runs] of [[768, 512, 7], [1920, 1280, 5], [4000, 2667, 3]]) {
        const image = imageAt(width, height);
        const palette = await ac.buildPalette(image, 16);
        const calls = [
            ['buildClustering', (o) => ac.buildClustering(image, o)],
            ['buildClustering precision 6', (o) => ac.buildClustering(image, { precision: 6, ...o })],
            ['quantize(image, 16)', (o) => ac.quantize(image, 16, o)],
            ['quantize(image, palette)', (o) => ac.quantize(image, palette, o)],
            ['quantize(image, palette) dithered', (o) => ac.quantize(image, palette, { dither: true, ...o })],
        ];
        for (const [name, call] of calls) {
            const one = [], sliced = [];
            for (let i = 0; i <= runs; i++) {
                const a = await timed(() => call({}));
                const b = await timed(() => call({ signal: new AbortController().signal }));
                if (i > 0) {one.push(a); sliced.push(b);}
            }
            out.push({ size: `${width}x${height}`, name,
                one: median(one.map((r) => r.total)), sliced: median(sliced.map((r) => r.total)),
                oneBlock: median(one.map((r) => r.worst)), slicedBlock: median(sliced.map((r) => r.worst)) });
        }
    }
    return out;
}, process.env.PROBE !== '0');
console.log('size        call                                 one-shot     sliced   change   longest block: one-shot  sliced');
for (const r of results) {
    console.log(`${r.size.padEnd(11)} ${r.name.padEnd(34)} ${r.one.toFixed(1).padStart(8)} ms ${r.sliced.toFixed(1).padStart(8)} ms ${(100 * (r.sliced / r.one - 1)).toFixed(1).padStart(6)}%   ${r.oneBlock.toFixed(1).padStart(10)} ms ${r.slicedBlock.toFixed(1).padStart(7)} ms`);
}
await browser.close();
