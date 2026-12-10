// Spike for the 5.0 API pitch: what would re-sending an image to a worker cost, if the handle that keeps the image
// (worker.cluster(image) → handle.quantizeWithPalette(palette)) went away? Compares, per call, mapping a kept image
// against sending the image with each call (worker.quantizeWithPalette(image, palette)), copied and transferred.
//
//   node bench/spikes/api-5/resend.mjs > bench/spikes/api-5/results-resend.txt
import { createWorker } from '../../../dist/worker.mjs';

function photoLike(w, h) {
    const d = new Uint8Array(w * h * 4);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
        const i = 4 * (y * w + x);
        d[i] = (128 + 100 * Math.sin(x / 37) * Math.cos(y / 53)) | 0;
        d[i + 1] = (128 + 90 * Math.sin((x + y) / 71)) | 0;
        d[i + 2] = (x * 255 / w + y * 31 % 17) | 0;
        d[i + 3] = 255;
    }
    return { data: d, format: 'rgba', width: w, height: h };
}

const median = (xs) => xs.sort((a, b) => a - b)[xs.length >> 1];
for (const [w, h] of [[768, 512], [4000, 3000]]) {
    const image = photoLike(w, h);
    for (const dither of [false, 'floyd-steinberg']) {
        const worker = createWorker();
        const transferring = createWorker({ transfer: true });
        const handle = await worker.cluster(image, { precision: 6 });
        const palette = await handle.getPalette(16);
        const reps = w > 1000 ? 7 : 25;
        const kept = [], copied = [], moved = [];
        for (let i = 0; i < reps; i++) {
            let t = performance.now(); await handle.quantizeWithPalette(palette, { dither }); kept.push(performance.now() - t);
            t = performance.now(); await worker.quantizeWithPalette(image, palette, { dither }); copied.push(performance.now() - t);
            const fresh = { ...image, data: image.data.slice() };
            t = performance.now(); await transferring.quantizeWithPalette(fresh, palette, { dither }); moved.push(performance.now() - t);
        }
        console.log(`${w}x${h} dither ${dither || 'off'}: kept image ${median(kept).toFixed(1)} ms, sent (copied) ${median(copied).toFixed(1)} ms, sent (transferred) ${median(moved).toFixed(1)} ms`);
        await handle.release(); await worker.terminate(); await transferring.terminate();
    }
}
