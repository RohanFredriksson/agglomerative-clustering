// 5.0 review, D3 follow-up: what slicing by default does to `Promise.all` over many images on one thread. Every call
// copies its image into the WebAssembly heap before it returns; a one-shot call then runs to the end before the next
// starts, but sliced calls interleave, so all the images (and their jobs) are in the heap at once, under its 2 GB cap.
// In Node through dist/, `signal` making the calls slice as they would by default on a page in 5.0.
//   node bench/spikes/api-5/concurrent.mjs > bench/spikes/api-5/results-concurrent.txt
import * as ac from '../../../dist/index.mjs';

const width = 4000, height = 2667;   // 10.7 MP, 42.7 MB of RGBA
const image = (seed) => {
    const data = new Uint8Array(width * height * 4);
    let s = seed;
    for (let i = 0; i < data.length; i += 4) {
        s = (s * 1103515245 + 12345) >>> 0;
        data[i] = (s >>> 8) & 0xf0; data[i + 1] = (s >>> 16) & 0xf0; data[i + 2] = (s >>> 24) & 0xf0; data[i + 3] = 255;
    }
    return { data, format: 'rgba', width, height };
};
console.log(`node ${process.version}, ${new Date().toISOString().slice(0, 10)}, ${width}x${height} images, 4096 colours each`);
for (const count of [4, 16, 32, 48]) {
    const images = Array.from({ length: count }, (_, i) => image(i + 1));
    for (const form of ['one-shot', 'sliced']) {
        const options = form === 'sliced' ? { signal: new AbortController().signal } : {};
        const t0 = performance.now();
        const results = await Promise.allSettled(images.map((img) => ac.buildPalette(img, 16, options)));
        const failed = results.filter((r) => r.status === 'rejected');
        console.log(`${String(count).padStart(2)} images, ${form.padEnd(8)}: ${(performance.now() - t0).toFixed(0).padStart(6)} ms, ${count - failed.length} done, ${failed.length} failed${failed.length ? ` (${failed[0].reason.code})` : ''}`);
    }
}
