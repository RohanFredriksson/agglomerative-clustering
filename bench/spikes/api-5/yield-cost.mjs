// Bringing down what slicing costs on a browser main thread (5.0 review, D3). Makes a patched copy of dist/ in
// build/yield-spike/ where the slice length (globalThis.__sliceMs) and the way a slice gives the thread back
// (globalThis.__yield: 'channel', a new MessageChannel each time, as shipped; 'reuse', one MessageChannel; 'scheduler',
// scheduler.yield(); 'timeout', setTimeout 0) can be chosen, and counts the yields. In headless Chromium:
//   1. each way of yielding alone, 300 times in a row, and one performance.now() call;
//   2. buildClustering and quantize(image, 16) one-shot against each variant, alternating, median of 5.
// DIST=<folder> measures another build (default dist/). Each slice is timed too (the longest, median over runs).
//   CHROMIUM_PATH=... node bench/spikes/api-5/yield-cost.mjs > bench/spikes/api-5/results-yield-cost.txt
import { chromium } from 'playwright-core';
import { readFileSync, writeFileSync, existsSync, rmSync, mkdirSync, cpSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { KODAK_IMAGES, ensureImage } from '../../../fixtures/kodak.js';

const root = fileURLToPath(new URL('../../../', import.meta.url));
const copy = `${root}build/yield-spike/dist`;
rmSync(`${root}build/yield-spike`, { recursive: true, force: true });
mkdirSync(`${root}build/yield-spike`, { recursive: true });
cpSync(`${root}${process.env.DIST || 'dist'}`, copy, { recursive: true });
let source = readFileSync(`${copy}/index.mjs`, 'utf8');
if (source.split('const sliceMs = 10;').length !== 2) {throw new Error('dist/index.mjs has changed: update the patch');}
// Read at every use, so each run can set it.
source = source.replace('const sliceMs = 10;', '').replace(/\bsliceMs\b/g, '(globalThis.__sliceMs || 10)');
const start = source.indexOf('const yieldNow = ');
const end = source.indexOf('\n\n// Like fetch', start);
if (start < 0 || end < 0) {throw new Error('dist/index.mjs has changed: update the patch');}
source = source.slice(0, start) + `let reused = null, waiting = null;
const yieldNow = () => {
    globalThis.__yields = (globalThis.__yields || 0) + 1;
    const how = globalThis.__yield || 'channel';
    if (how === 'scheduler') {return scheduler.yield();}
    if (how === 'reuse') {
        if (!reused) {reused = new MessageChannel(); reused.port1.onmessage = () => {const resolve = waiting; waiting = null; resolve();};}
        return new Promise((resolve) => {waiting = resolve; reused.port2.postMessage(null);});
    }
    if (how === 'timeout') {return new Promise((resolve) => setTimeout(resolve, 0));}
    return new Promise((resolve) => {
        const {port1, port2} = new MessageChannel();
        port1.onmessage = () => {port1.close(); port2.close(); resolve();};
        port2.postMessage(null);
    });
};` + source.slice(end);
// Times every slice: the longest is what a page feels.
source = `const __slice = (f) => {const t = performance.now(); const r = f(); globalThis.__longest = Math.max(globalThis.__longest || 0, performance.now() - t); return r;};\n` + source;
const steps = source.match(/wasm\._(clustering|mapping)_job_step\(job, \(globalThis\.__sliceMs \|\| 10\)\)/g) || [];
if (steps.length !== 2) {throw new Error('dist/index.mjs has changed: update the slice timing');}
source = source.replace(/wasm\._(clustering|mapping)_job_step\(job, \(globalThis\.__sliceMs \|\| 10\)\)/g, (call) => `__slice(() => ${call})`);
writeFileSync(`${copy}/index.mjs`, source);
// The clock the WebAssembly reads to end a slice: counted, and replaceable by one that always says 0 (globalThis.__fakeClock),
// so a run with it is the sliced path with no clock cost at all.
const glue = readFileSync(`${copy}/clustering.js`, 'utf8');
if (glue.split('_emscripten_get_now=()=>performance.now()').length !== 2) {throw new Error('dist/clustering.js has changed: update the patch');}
writeFileSync(`${copy}/clustering.js`, glue.replace('_emscripten_get_now=()=>performance.now()', '_emscripten_get_now=()=>(globalThis.__fakeClock ? 0 : (globalThis.__countClock && globalThis.__clockReads++, performance.now()))'));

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

const out = await page.evaluate(async () => {
    const lines = [];
    // 1. Yielding alone.
    const ways = {
        channel: () => new Promise((resolve) => {const { port1, port2 } = new MessageChannel(); port1.onmessage = () => {port1.close(); port2.close(); resolve();}; port2.postMessage(null);}),
        reuse: (() => {const c = new MessageChannel(); let w = null; c.port1.onmessage = () => w(); return () => new Promise((resolve) => {w = resolve; c.port2.postMessage(null);});})(),
        scheduler: () => scheduler.yield(),
        timeout: () => new Promise((resolve) => setTimeout(resolve, 0)),
    };
    lines.push('1. One yield, alone (median of 5 rounds of 300)');
    for (const [name, way] of Object.entries(ways)) {
        const rounds = [];
        for (let r = 0; r < 6; r++) {const t = performance.now(); for (let i = 0; i < 300; i++) {await way();} rounds.push((performance.now() - t) / 300);}
        rounds.shift();
        lines.push(`   ${name.padEnd(10)} ${(rounds.sort((a, b) => a - b)[2] * 1000).toFixed(0).padStart(6)} µs`);
    }
    // 2. Calls.
    const ac = await import('/build/yield-spike/dist/index.mjs');
    const bitmap = await createImageBitmap(await (await fetch('/fixtures/images/kodim23.png')).blob());
    const imageAt = (w, h) => {const c = new OffscreenCanvas(w, h).getContext('2d'); c.drawImage(bitmap, 0, 0, w, h); return c.getImageData(0, 0, w, h);};
    // A slice of 1e9 ms never ends early, so that run is the sliced path without a single yield: it shows what the
    // timed path costs on its own (reading the clock), apart from giving the thread back.
    const variants = (globalThis.__variants = [['channel', 10], ['scheduler', 10], ['channel', 1e9, 'fake clock']]);
    {
        const rounds = [];
        for (let r = 0; r < 6; r++) {let x = 0; const t = performance.now(); for (let i = 0; i < 1e6; i++) {x += performance.now();} rounds.push((performance.now() - t) / 1e6); if (x < 0) {lines.push('');}}
        rounds.shift();
        lines.push(`   performance.now() ${(rounds.sort((a, b) => a - b)[2] * 1e6).toFixed(0).padStart(5)} ns`);
    }
    lines.push('', '2. Sliced against one-shot (median of 5, alternating)');
    lines.push('   size        call                   one-shot   variant                       sliced   change  yields  per yield  longest slice');
    for (const [w, h] of [[768, 512], [1920, 1280], [4000, 2667]]) {
        const image = imageAt(w, h);
        for (const [name, call] of [['buildClustering', (o) => ac.buildClustering(image, o)], ['quantize(image, 16)', (o) => ac.quantize(image, 16, o)]]) {
            const one = [], sliced = variants.map(() => []), yields = variants.map(() => 0), longest = variants.map(() => []);
            const rounds = w > 3000 ? 4 : 6;
            for (let r = 0; r < rounds; r++) {
                for (let v = -1; v < variants.length; v++) {
                    if (v >= 0) {globalThis.__yield = variants[v][0]; globalThis.__sliceMs = variants[v][1];}
                    globalThis.__fakeClock = v >= 0 && variants[v][2] === 'fake clock';
                    globalThis.__yields = 0; globalThis.__longest = 0;
                    const t = performance.now();
                    await call(v < 0 ? {} : { signal: new AbortController().signal });
                    const took = performance.now() - t;
                    if (r === 0) {continue;}
                    if (v < 0) {one.push(took);} else {sliced[v].push(took); yields[v] = globalThis.__yields; longest[v].push(globalThis.__longest);}
                }
            }
            const median = (a) => [...a].sort((x, y) => x - y)[a.length >> 1];
            // How often the shipped slicing reads the clock (counted in a run of its own, since counting costs time).
            globalThis.__yield = 'channel'; globalThis.__sliceMs = 10; globalThis.__fakeClock = false; globalThis.__countClock = true; globalThis.__clockReads = 0;
            await call({ signal: new AbortController().signal });
            globalThis.__countClock = false;
            const reads = globalThis.__clockReads;
            const base = median(one);
            lines.push(`   ${`${w}x${h}`.padEnd(11)} ${name.padEnd(22)} clock reads in one sliced call (10 ms): ${reads}`);
            variants.forEach(([how, ms, clock], v) => {
                const m = median(sliced[v]);
                lines.push(`   ${`${w}x${h}`.padEnd(11)} ${name.padEnd(22)} ${base.toFixed(1).padStart(7)} ms ${`${how} ${ms >= 1e9 ? 'never' : `${ms} ms`}${clock ? `, ${clock}` : ''}`.padEnd(26)} ${m.toFixed(1).padStart(8)} ms ${(100 * (m / base - 1)).toFixed(1).padStart(6)}% ${String(yields[v]).padStart(6)} ${((m - base) / Math.max(1, yields[v]) * 1000).toFixed(0).padStart(7)} µs ${(ms >= 1e9 ? '' : `${median(longest[v]).toFixed(1)} ms`).padStart(9)}`);
            });
        }
    }
    return lines;
});
console.log(out.join('\n'));
await browser.close();
