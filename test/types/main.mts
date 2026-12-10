// Consumer type tests, compiled by `npm run test:types` against the built declarations (dist/*.d.ts, *.d.cts) with strict mode and
// skipLibCheck off, under nodenext (ESM and CommonJS importers) and bundler resolution. `@ts-expect-error` lines must NOT compile.
import { version, formatVersion, Palette, Clustering, errorCodes, isCodedError, init, buildClustering, buildPalette, quantize, quantizeToIndices, chooseFrom } from 'agglomerative-clustering';
import type { ImageLike, RawImage, ClusteringInfo, IndexedImage, ErrorCode, CodedError, ProgressOptions, InitOptions, QuantizeIndexOptions, Swatches, ColorSpace, ErrorArgument, ChooseOptions, PaletteChoice, SavedClustering, SavedPalette, Engine, PaletteOptions, PaletteIndexOptions } from 'agglomerative-clustering';
import * as mainEntry from 'agglomerative-clustering';

declare const bytes: Uint8Array;
declare const imageData: ImageData;
declare const raw: RawImage;
const rgba: RawImage<'rgba'> = { data: bytes, format: 'rgba', width: 4, height: 4 };
const controller = new AbortController();

async function main() {
    await init();
    await init({ wasm: 'https://cdn.example.com/clustering.wasm' });
    await init({ wasm: new URL('https://x.test/c.wasm') });
    await init({ wasm: new ArrayBuffer(8) });
    await init({ wasm: new Uint8Array(8) });
    declare_module: {
        const m = null as unknown as WebAssembly.Module;
        await init({ wasm: m });
    }

    const clustering: Clustering = await buildClustering(imageData, { colorSpace: 'oklab', precision: 6, alpha: 'ignore', signal: controller.signal, onProgress: (p: number) => void p });
    const palette: Palette = await buildPalette(rgba, 16, { signal: controller.signal });
    // Cuts are synchronous.
    const cut: Palette = clustering.getPalette(8);
    const swatches: Swatches = clustering.getSwatches(8);
    const weights: Float64Array = swatches.weights;
    const info: ClusteringInfo = clustering.getClusteringInfo();
    const libraryVersion: string = version;
    const stored: number = formatVersion;
    // A stored clustering in an older format than this build writes: cluster the image again.
    if (clustering.formatVersion < formatVersion) {const total: number = info.totalWeight; void total;}
    const most: number = clustering.maxColors;
    // @ts-expect-error the version is a constant
    version = '0';
    void libraryVersion; void stored; void most;
    const mse: Float64Array = info.mse;
    const explained: Float64Array = info.explained;

    // The result type follows the input type.
    const b: ImageData = await quantize(imageData, 8, { colorSpace: 'oklab', dither: true, onProgress: () => {} });
    const c: RawImage = await quantize(raw, 8);
    const sameFormat: RawImage<'rgba'> = await quantize(rgba, 8);
    const e: ImageData = await quantize(imageData, palette);
    const mappedWithProgress: ImageData = await quantize(imageData, palette, { dither: 'ordered', signal: controller.signal, onProgress: (p) => void p });
    void mappedWithProgress; void sameFormat;

    const indexed: IndexedImage = await quantizeToIndices(imageData, 256, { transparent: true });
    const cutoff: IndexedImage = await quantizeToIndices(raw, 255, { transparent: 200, signal: controller.signal });
    const t: number | null = indexed.transparentIndex;
    const bits: 8 | 16 | 32 = indexed.indexBits;
    const idx: Uint8Array | Uint16Array | Uint32Array = indexed.indices;
    const entries: Uint8Array = indexed.entries;
    const size: number = indexed.width * indexed.height;
    void entries; void size;

    // A palette knows its colour space; its bytes are a field. Stored bytes become a Clustering by construction.
    const space: ColorSpace = palette.colorSpace;
    const colours: number = palette.size;
    const asBytes: Uint8Array = palette.bytes;
    const reusable: Palette = indexed.palette;
    await quantizeToIndices(imageData, reusable, { transparent: true });
    const recorded: false | number = clustering.getClusteringInfo().transparent;
    await quantizeToIndices(imageData, clustering.getPalette(255), { transparent: recorded });
    const typed: Clustering = new Clustering(plainBytes);
    const made: Palette = new Palette(plainBytes, 'oklab');
    await quantize(imageData, made);
    await quantize(imageData, plainBytes);
    await quantize(imageData, [0, 0, 0, 255, 255, 255]);
    typed.getPalette(4);
    void [space, colours, asBytes];

    // Saving and cloning: toJSON and the constructors take each other's output.
    const savedClustering: SavedClustering = clustering.toJSON();
    const base64: string = savedClustering.bytes;
    void base64;
    new Clustering(savedClustering);
    new Clustering(JSON.parse(JSON.stringify(clustering)) as SavedClustering);
    new Clustering(structuredClone(clustering));
    new Clustering({ bytes: clustering.bytes });
    const savedPalette: SavedPalette = palette.toJSON();
    new Palette(savedPalette);
    new Palette(palette);
    new Palette(structuredClone(palette));
    new Palette({ bytes: [0, 0, 0] });
    new Palette(savedPalette, 'oklab');

    const code: ErrorCode = 'invalid-argument';
    // isCodedError narrows an unknown catch value, with no cast; errorCodes is the list of every code.
    try { await buildPalette(imageData, 0); } catch (error: unknown) { if (isCodedError(error)) { const code: ErrorCode = error.code; const message: string = error.message; void [code, message]; } }
    const codes: readonly ErrorCode[] = errorCodes;
    // @ts-expect-error The list is read-only.
    codes.push('invalid-argument');
    // @ts-expect-error invalid-handle is gone with the handles
    const gone: ErrorCode = 'invalid-handle';
    void gone;
    try { await buildPalette(imageData, 0); } catch (error) { const coded = error as CodedError; const same: ErrorCode = coded.code; const which: ErrorArgument | undefined = coded.argument; if (which === 'options.colorSpace' || which === 'k') {void which;} void same; }
    const run: ProgressOptions = { signal: controller.signal, onProgress(p) { void p; } };
    const initOptions: InitOptions = {};
    const asLike: ImageLike = imageData;
    const indexOptions: QuantizeIndexOptions = { transparent: true, colorSpace: 'oklab' };
    void [cut, weights, mse, explained, b, c, e, cutoff, t, bits, idx, code, run, initOptions, asLike, indexOptions];
}

// The module satisfies Engine, as a worker does.
const engine: Engine = mainEntry;
void engine;

// Things that must not compile.
declare const plainBytes: Uint8Array;
declare const aClustering: Clustering;
// @ts-expect-error a bare Uint8Array is not an image: it says neither its layout nor its size
buildPalette(bytes, 4);
// @ts-expect-error an image object says its size
buildPalette({ data: bytes, format: 'rgba' }, 4);
// @ts-expect-error stored bytes need `new Clustering(bytes)` to be a clustering
plainBytes.getPalette(4);
async function mistakes() {
    // @ts-expect-error a palette is not a clustering
    (await buildPalette(imageData, 4)).getPalette(4);
    // @ts-expect-error a palette is not bytes: read palette.bytes
    const notBytes: Uint8Array = await buildPalette(imageData, 4);
    // @ts-expect-error nor has it a length
    (await buildPalette(imageData, 4)).length;
    void notBytes;
}
void mistakes;
// @ts-expect-error a clustering is not a palette
quantize(imageData, aClustering);
// @ts-expect-error nor in the indexed form
quantizeToIndices(imageData, aClustering);
// @ts-expect-error unknown option
buildPalette(imageData, 4, { reserveTransparent: true });
// @ts-expect-error width is the image's, not an option
quantize(imageData, 4, { dither: true, width: 4 });
// @ts-expect-error the curve is called mse
declare const oldInfo: ClusteringInfo; oldInfo.errors;
// @ts-expect-error colors is gone: the colours without the transparent entry are `palette`
declare const oldIndexed: IndexedImage; oldIndexed.colors;
// @ts-expect-error wrong signal type
buildClustering(imageData, { signal: 'abort' });
// @ts-expect-error cutoff must be boolean or number
quantizeToIndices(imageData, 4, { transparent: 'yes' });
// @ts-expect-error k must be a number
buildPalette(imageData, '4');
// @ts-expect-error cuts are synchronous now
aClustering.getPalette(8).then;
// @ts-expect-error the fields are read-only
aClustering.colorSpace = 'rgb';
// @ts-expect-error a clustering is not made from a palette's saved form
new Clustering({ bytes: [0, 0, 0] });
// @ts-expect-error nor from a number
new Palette(9);
// Under exactOptionalPropertyTypes (on in this config), an option that may be undefined can still be passed through, as
// the runtime treats undefined as not given.
declare const maybeDither: boolean | undefined, maybeSignal: AbortSignal | undefined;
quantize(imageData, 4, { dither: maybeDither, signal: maybeSignal, colorSpace: undefined, precision: undefined });
buildPalette(imageData, 4, { onProgress: undefined, alpha: undefined, transparent: undefined });

// Clustering's methods: synchronous reads.
function methods(c: Clustering) {
    const p: Palette = c.getPalette(8);
    const s: Swatches = c.getSwatches(8);
    const i: ClusteringInfo = c.getClusteringInfo();
    const restored: Palette = new Clustering(plainBytes).getPalette(4);
    // @ts-expect-error a cut takes no options
    c.getPalette(4, {});
    // @ts-expect-error mapping is an engine call: quantize(image, clustering.getPalette(k))
    c.quantize(imageData, 4);
    // @ts-expect-error chooseFrom is an engine call: chooseFrom(clustering, palette, k)
    c.chooseFrom(plainBytes, 4);
    // @ts-expect-error a palette has no methods but toJSON
    p.quantize(imageData, 4);
    void [s, i, restored];
}
void methods;
void main;

// chooseFrom is a function of both entries.
async function choose(c: Clustering) {
    const choice: PaletteChoice = await chooseFrom(c, plainBytes, 4, { colorSpace: 'oklab', signal: controller.signal });
    const chosenIndices: number[] = choice.indices;
    const chosenPalette: Palette = choice.palette;
    const chooseOptions: ChooseOptions = { colorSpace: undefined, signal: undefined };
    await chooseFrom(c, new Palette(plainBytes), 4, chooseOptions);
    // @ts-expect-error chooseFrom takes no progress callback
    chooseFrom(c, plainBytes, 4, { onProgress() {} });
    // @ts-expect-error a clustering is not a palette
    chooseFrom(c, c, 4);
    // @ts-expect-error stored bytes need new Clustering(bytes)
    chooseFrom(plainBytes, plainBytes, 4);
    void [chosenIndices, chosenPalette];
}
void choose;

// quantize and quantizeToIndices take a palette where k goes, with the mapping options only.
async function paletteForms(palette: Palette, choice: number | Palette) {
    const mapped: ImageData = await quantize(imageData, palette, { dither: 'ordered' });
    const mappedRaw: RawImage = await quantize(raw, [0, 0, 0, 255, 255, 255]);
    const indexed: IndexedImage = await quantizeToIndices(raw, palette, { transparent: true });
    // a value typed as either form compiles, with the options both forms take
    const either: ImageData = await quantize(imageData, choice, { dither: true });
    const eitherIndexed: IndexedImage = await quantizeToIndices(imageData, choice, { transparent: 128 });
    const options: PaletteOptions = { dither: 0.5 };
    const indexOptions: PaletteIndexOptions = { dither: 0.5, transparent: true };
    void mapped; void mappedRaw; void indexed; void either; void eitherIndexed; void options; void indexOptions;
    // @ts-expect-error nothing is clustered with a palette, so precision is not an option
    await quantize(imageData, palette, { precision: 6 });
    // @ts-expect-error not in a variable either
    const tuned = { precision: 6 }; await quantize(imageData, palette, tuned);
    // @ts-expect-error a palette matches in its own space: no colorSpace with one
    await quantize(imageData, palette, { colorSpace: 'oklab' });
    // @ts-expect-error nor is transparent, which only leaves pixels out of clustering in quantize
    await quantize(imageData, palette, { transparent: true });
    // @ts-expect-error nor alpha
    await quantizeToIndices(imageData, palette, { alpha: 'ignore' });
    // @ts-expect-error a clustering is not a palette
    await quantize(imageData, await buildClustering(imageData));
    // @ts-expect-error clustering options need a number of colours
    await quantize(imageData, choice, { precision: 6 });
}
void paletteForms;
