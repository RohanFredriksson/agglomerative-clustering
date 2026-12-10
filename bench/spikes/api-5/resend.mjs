// Spike for the 5.0 API comparison (docs/superpowers/specs/2026-12-10-5-0-b-and-c.html): what would re-sending an image to
// a worker cost, if the handle that keeps the image (worker.cluster(image) → handle.quantizeWithPalette(palette)) went away?
//
// A slider re-maps the same image on every tick, and the caller keeps its image, so three ways are compared per call:
//   kept         the 4.x handle: the image stays in the worker, only the palette is sent;
//   copied       worker.quantizeWithPalette(image, palette): the image is structured-cloned with every call;
//   transferred  createWorker({ transfer: true }): the caller copies its image (data.slice(), inside the timer, since a
//                transfer empties the buffer it sends) and transfers the copy.
// Each (size, mode, dither) runs in a fresh Node process, so peak memory is that mode's alone. Peak memory is the highest
// process RSS (main thread and worker together) sampled every 2 ms during the mapping calls, minus the RSS just before them.
// The first call of each run is a warm-up and isn't timed.
//
//   node bench/spikes/api-5/resend.mjs > bench/spikes/api-5/results-resend.txt
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { createWorker } from '../../../dist/worker.mjs';

const sizes = [[768, 512, 25], [4000, 3000, 7], [8000, 6000, 5]];
const modes = ['kept', 'copied', 'transferred'];
const dithers = ['off', 'floyd-steinberg'];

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
const median = (xs) => [...xs].sort((a, b) => a - b)[xs.length >> 1];
const mb = (bytes) => (bytes / 2 ** 20).toFixed(0);

async function child(w, h, reps, mode, dither) {
    const image = photoLike(w, h);
    const options = { dither: dither === 'off' ? false : dither };
    // The palette comes from a separate worker that is then stopped, so the mode's worker holds only what the mode needs.
    const helper = createWorker();
    const palette = await helper.buildPalette(image, 16, { precision: 6 });
    await helper.terminate();

    const worker = createWorker({ transfer: mode === 'transferred' });
    let call;
    if (mode === 'kept') {
        const handle = await worker.cluster(image, { precision: 6 });
        call = () => handle.quantizeWithPalette(palette, options);
    } else if (mode === 'copied') {
        call = () => worker.quantizeWithPalette(image, palette, options);
    } else {
        call = () => worker.quantizeWithPalette({ ...image, data: image.data.slice() }, palette, options);
    }
    await call();
    globalThis.gc?.();
    const before = process.memoryUsage().rss;
    let peak = before;
    const sampler = setInterval(() => { peak = Math.max(peak, process.memoryUsage().rss); }, 2);
    const times = [];
    for (let i = 0; i < reps; i++) {
        const t = performance.now();
        await call();
        times.push(performance.now() - t);
        peak = Math.max(peak, process.memoryUsage().rss);
    }
    clearInterval(sampler);
    await worker.terminate();
    console.log(JSON.stringify({ ms: median(times), extra: peak - before }));
}

if (process.argv[2] === 'child') {
    const [w, h, reps] = process.argv.slice(3, 6).map(Number);
    await child(w, h, reps, process.argv[6], process.argv[7]);
} else {
    const self = fileURLToPath(import.meta.url);
    console.log('Median time per call; peak extra memory (process RSS during the calls, above the RSS before them).');
    console.log('Mapping to a 16-colour palette, Node ' + process.version + '.');
    for (const [w, h, reps] of sizes) {
        for (const dither of dithers) {
            const cells = [];
            const results = {};
            for (const mode of modes) {
                const run = spawnSync(process.execPath, ['--expose-gc', self, 'child', w, h, reps, mode, dither], { encoding: 'utf8', maxBuffer: 1 << 20 });
                if (run.status !== 0) throw new Error(run.stderr);
                results[mode] = JSON.parse(run.stdout.trim().split('\n').pop());
                cells.push(`${mode} ${results[mode].ms.toFixed(1)} ms, +${mb(results[mode].extra)} MB`);
            }
            const slower = (m) => `${(100 * (results[m].ms / results.kept.ms - 1)).toFixed(0)}%`;
            console.log(`${w}x${h} (${(w * h / 1e6).toFixed(1)} MP) dither ${dither}: ${cells.join('; ')}; vs kept: copied ${slower('copied')}, transferred ${slower('transferred')}`);
        }
    }
}
