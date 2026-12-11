// See main.mts.
import { createWorker, init, buildPalette, buildClustering, quantize, quantizeToIndices, chooseFrom, terminate } from 'agglomerative-clustering/worker';
import { Palette, Clustering } from 'agglomerative-clustering/worker';
import type { PaletteChoice, AgglomerativeWorker, ImageLike, ErrorCode, CodedError, ProgressOptions, InitOptions, SharedInitOptions, WorkerOptions, Engine, SavedClustering } from 'agglomerative-clustering/worker';
import * as mainEntry from 'agglomerative-clustering';

declare const imageData: ImageData;
declare const bytes: Uint8Array;
const controller = new AbortController();

async function main() {
    const worker: AgglomerativeWorker = createWorker({ transfer: false, wasm: 'x.wasm' });
    await worker.init({ wasm: new Uint8Array(1) });
    // A worker script of your own, for bundlers that don't emit the package's (a URL, or a path in Node).
    const options: WorkerOptions = { script: new URL('/assets/agglomerative-clustering/worker-thread.mjs', 'https://example.com') };
    createWorker(options);
    createWorker({ script: './node_modules/agglomerative-clustering/dist/worker-thread.mjs' });
    const shared: SharedInitOptions = { script: '/assets/worker-thread.mjs', wasm: '/assets/clustering.wasm' };
    await init(shared);
    // @ts-expect-error A worker's own init takes no script: it is chosen with createWorker({ script }).
    await worker.init({ script: 'x.mjs' });

    // A clustering from a worker cuts on this thread, synchronously.
    const clustering: Clustering = await worker.buildClustering(imageData, { signal: controller.signal, onProgress: (p) => void p });
    const palette: Palette = clustering.getPalette(8);
    const mse: Float64Array = clustering.getClusteringInfo().mse;
    const q: ImageData = await worker.quantize(imageData, palette, { dither: true, signal: controller.signal, onProgress: (p) => void p });
    const indexed = await worker.quantizeToIndices(imageData, clustering.getPalette(15), { transparent: 128 });
    const choice: PaletteChoice = await worker.chooseFrom(clustering, new Uint8Array(36), 12);
    const sharedChoice: PaletteChoice = await chooseFrom(clustering, new Uint8Array(36), 12, { colorSpace: 'oklab' });
    const saved: SavedClustering = clustering.toJSON();
    void [choice, sharedChoice, saved];
    await terminate();

    // The result type follows the input type, as in the main entry.
    const x: ImageData = await quantize(imageData, 4, { signal: controller.signal });
    const z = await quantizeToIndices(imageData, 4, { transparent: true });
    const p: Palette = await buildPalette(imageData, 4);
    const fromShared: Clustering = await buildClustering(imageData);
    await init();
    const code: ErrorCode = 'worker-terminated';
    const e = null as unknown as CodedError;
    const run: ProgressOptions = {};
    const o: InitOptions = {};
    const like: ImageLike = imageData;
    void [fromShared, new Palette(bytes, 'oklab'), q, palette, mse, indexed, x, z, p, code, e, run, o, like];
}

// A worker and the main entry are both an Engine, so a helper can take either.
async function helper(engine: Engine) { return engine.buildPalette(imageData, 8); }
declare const someWorker: AgglomerativeWorker;
helper(someWorker);
helper(mainEntry);
// @ts-expect-error handles are gone: a worker has no cluster
someWorker.cluster(imageData);
// @ts-expect-error nor load
someWorker.load(bytes);
void main;

// The palette forms of quantize and quantizeToIndices, on a worker and in the shared worker.
async function paletteForms(worker: AgglomerativeWorker, palette: Palette, choice: number | Palette) {
    const mapped: ImageData = await worker.quantize(imageData, palette, { dither: true });
    const indexed = await quantizeToIndices(imageData, choice, { transparent: true });
    const fromWorker = await worker.quantizeToIndices(imageData, palette);
    void mapped; void indexed; void fromWorker;
    // @ts-expect-error a bare Uint8Array is not an image
    await quantize(bytes, palette);
    // @ts-expect-error nothing is clustered with a palette
    await worker.quantize(imageData, palette, { precision: 6 });
    // @ts-expect-error nothing is clustered with a palette
    await quantizeToIndices(imageData, palette, { alpha: 'weight' });
}
void paletteForms;
