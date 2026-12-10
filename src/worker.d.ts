// `[Symbol.asyncDispose]` on handles needs TypeScript's `esnext.disposable` lib (TypeScript 5.2 and newer); this
// directive pulls it in. Older TypeScript versions report it unless `skipLibCheck` is on, as it is in most setups.
/// <reference lib="esnext.disposable" />

import type {
    ImageLike, RawImage, PlatformImageData, ClusteringOptions, MappingOptions, QuantizeOptions, QuantizeIndexOptions, MappingIndexOptions,
    IndexOptions, IndexedImage, ClusteringInfo, InitOptions, ImageResult, PaletteLike, Swatches, ChooseOptions, PaletteChoice,
} from './index.js';
import type { Palette, Clustering } from './index.js';

/** The same class as the main entry's `Palette`: flat RGB bytes that know their colour space. */
export { Palette } from './index.js';

/**
 * The same class as the main entry's `Clustering`. Its methods run on the calling thread and need the main entry imported
 * there; off the thread, use `worker.load(clustering)` or `cluster()` (both deprecated: 5.0 cuts in JavaScript on any thread).
 */
export { Clustering } from './index.js';

/** The same list as the main entry's `errorCodes`: the worker entry's errors have the same codes. */
export { errorCodes } from './index.js';

/** The same lists as the main entry's: every colour space, image format, alpha mode, dither method and step count. */
export { colorSpaces, imageFormats, alphaModes, ditherMethods, ditherSteps } from './index.js';

/** The main entry's `isCodedError`: true for this library's errors, from either entry. */
export { isCodedError } from './index.js';

/** The version of this library, as in its `package.json`: the same value as the main entry's `version`. */
export const version: string;

/** The version of the data this library stores (clusterings): the same value as the main entry's `formatVersion`. */
export const formatVersion: number;

export type {
    ImageFormat, RawImage, ImageLike, PaletteLike, PlatformImageData, ImageResult, WasmModule, ColorSpace, AlphaMode, DitherMethod, DitherOptions, DitherSteps, ClusteringOptions, MappingOptions, QuantizeOptions,
    ErrorCode, ErrorArgument, CodedError, InitOptions, ProgressOptions, CancelOptions, IndexOptions, QuantizeIndexOptions, MappingIndexOptions, IndexedImage, ClusteringInfo, Swatches, ChooseOptions, PaletteChoice,
} from './index.js';

// The image and options of the overloads that aren't deprecated, as in the main entry: what 5.0 takes. Internal.
/** An image as 5.0 takes it: `ImageData`, or a `RawImage` with `width` and `height`. Internal. */
type SizedImage = PlatformImageData | (RawImage & { width: number; height: number });
/** `QuantizeOptions` without `width`. Internal. */
type CountOptions = Omit<QuantizeOptions, 'width'>;
/** `QuantizeIndexOptions` without `width`. Internal. */
type CountIndexOptions = Omit<QuantizeIndexOptions, 'width'>;
/** `MappingOptions` without `colorSpace` and `width`: a palette says where it matches. Internal. */
type PaletteMapOptions = Omit<MappingOptions, 'colorSpace' | 'width'>;
/** `MappingIndexOptions` without `colorSpace` and `width`. Internal. */
type PaletteIndexMapOptions = Omit<MappingOptions & IndexOptions, 'colorSpace' | 'width'>;

/** Options for `createWorker`. */
export interface WorkerOptions {
    /**
     * `false` (default): images are copied to the worker. `true`: their pixel buffers are transferred instead,
     * which is faster for large images but leaves the caller's buffer detached (empty) afterwards. Only pixels that
     * are a whole buffer of their own are transferred: a view into part of a larger buffer (a subarray, a small Node
     * Buffer) is copied, so the caller's other data in that buffer is never detached.
     */
    transfer?: boolean | undefined;
    /** Where the worker gets its WebAssembly module; see `InitOptions`. It is sent as the worker's first call. */
    wasm?: InitOptions['wasm'] | undefined;
    /**
     * The worker script to start, where the package's own isn't emitted or found: Angular's application builder, esbuild
     * or Rollup without a worker plugin, a bundled Electron main process run from another directory. Point it at a copy
     * of the package's `dist/worker-thread.mjs`, served or kept next to the rest of `dist/` (which it imports). A URL
     * (relative URLs resolve against the page), or in Node a path (relative to the working directory) or `file:` URL.
     */
    script?: string | URL | undefined;
}

/** Options for the worker entry's shared `init`: the main entry's, plus the shared worker's `script`. */
export interface SharedInitOptions extends InitOptions {
    /**
     * The shared worker's script (see `WorkerOptions.script`). Give it before any other call to the worker entry's
     * functions: once the shared worker has started, a different script is rejected (call `terminate()` first).
     */
    script?: string | URL | undefined;
}

/**
 * An image and its clustering, kept in the worker so re-cutting and re-mapping them copies nothing across.
 *
 * @deprecated Removed in 5.0, where worker calls take the image and a palette, with no handles. 4.x has no way to cut in a worker without one, so keep using
 *     it there; the nearest without a handle is `worker.buildClustering(image)`, cut on the calling thread with `clustering.getPalette(k)` (main
 *     entry needed), then `worker.quantize(image, palette)`, which sends the image each time.
 */
export interface ClusteringHandle<Image extends ImageLike = ImageLike> {
    getClustering(): Promise<Clustering>;
    /** The k-colour palette of the clustering. */
    getPalette(k: number): Promise<Palette>;
    /** Palette, weights and shares of the k-colour cut. */
    getSwatches(k: number): Promise<Swatches>;
    /** The error curve and totals of the clustering. */
    getClusteringInfo(): Promise<ClusteringInfo>;
    /** The main entry's `clustering.chooseFrom`, run in the worker on the kept clustering: picks `k` entries of a fixed palette. Takes `colorSpace` and `signal`. */
    chooseFrom(palette: PaletteLike, k: number, options?: ChooseOptions): Promise<PaletteChoice>;
    /** Maps the kept image to the k-colour palette. Returns the same type as the image given to `cluster`. */
    quantize(k: number, options?: MappingOptions): Promise<Image>;
    quantizeToIndices(k: number, options?: MappingIndexOptions): Promise<IndexedImage>;
    /** Maps the kept image to a palette of your own (an edited swatch, a brand palette) without sending the pixels again. */
    quantizeWithPalette(palette: PaletteLike, options?: MappingOptions): Promise<Image>;
    quantizeToIndicesWithPalette(palette: PaletteLike, options?: MappingIndexOptions): Promise<IndexedImage>;
    /**
     * Frees the image and clustering in the worker. Later calls on the handle fail. Call it when you are done, or
     * declare the handle with `await using`, which does. A handle that is dropped without either is freed once it is
     * garbage-collected, but when that happens is up to the JavaScript engine.
     */
    release(): Promise<void>;
    /** The same as `release()`, for `await using`. Present where the runtime has `Symbol.asyncDispose`. */
    [Symbol.asyncDispose](): Promise<void>;
}

/**
 * A stored clustering, kept in the worker (from `worker.load`): cut it and map images with it without sending it again.
 * It holds no image, so the mapping methods take the image, then k (`cluster` keeps the image and maps it with `quantize(k)`).
 * There is no `getClustering()`: you passed the clustering in and still have it.
 *
 * @deprecated Removed in 5.0, where cuts of a `Clustering` run in JavaScript on any thread and worker calls take a palette.
 *     4.x has no way to cut in a worker without one, so keep using
 *     it there; the nearest without a handle is `worker.buildClustering(image)`, cut on the calling thread with `clustering.getPalette(k)` (main
 *     entry needed), then `worker.quantize(image, palette)`, which sends the image each time.
 */
export interface LoadedClusteringHandle {
    /** The k-colour palette of the clustering. */
    getPalette(k: number): Promise<Palette>;
    /** Palette, weights and shares of the k-colour cut. */
    getSwatches(k: number): Promise<Swatches>;
    /** The error curve and totals of the clustering. */
    getClusteringInfo(): Promise<ClusteringInfo>;
    /** The main entry's `clustering.chooseFrom`, run in the worker on the kept clustering: picks `k` entries of a fixed palette. Takes `colorSpace` and `signal`. */
    chooseFrom(palette: PaletteLike, k: number, options?: ChooseOptions): Promise<PaletteChoice>;
    /** Maps `image` to the k-colour palette of the kept clustering. Returns the same type as the image given. */
    quantize<Image extends ImageLike>(image: Image, k: number, options?: MappingOptions): Promise<ImageResult<Image>>;
    /** Maps `image` to indices into the k-colour palette of the kept clustering. */
    quantizeToIndices(image: ImageLike, k: number, options?: MappingIndexOptions): Promise<IndexedImage>;
    /**
     * Frees the clustering in the worker. Later calls on the handle fail. Call it when you are done, or declare the
     * handle with `await using`, which does. A handle that is dropped without either is freed once it is garbage-collected,
     * but when that happens is up to the JavaScript engine.
     */
    release(): Promise<void>;
    /** The same as `release()`, for `await using`. Present where the runtime has `Symbol.asyncDispose`. */
    [Symbol.asyncDispose](): Promise<void>;
}

/** The main entry's functions, run in a worker, plus handles and `terminate`. */
export interface AgglomerativeWorker {
    /**
     * Records `wasm` (the only option; `createWorker({ wasm })` does the same) and warms the worker up. Resolves once the
     * options are recorded, without waiting for the worker: a worker that can't start or load fails the calls that follow.
     */
    init(options?: InitOptions): Promise<void>;
    /** The main entry's `buildClustering`, run in this worker. */
    buildClustering(image: SizedImage, options?: ClusteringOptions): Promise<Clustering>;
    /** @deprecated 5.0 takes an image with its size: `{ data, format, width, height }` or an `ImageData`. */
    buildClustering(image: ImageLike, options?: ClusteringOptions): Promise<Clustering>;
    /** The main entry's `buildPalette`, run in this worker. */
    buildPalette(image: SizedImage, k: number, options?: ClusteringOptions): Promise<Palette>;
    /** @deprecated 5.0 takes an image with its size: `{ data, format, width, height }` or an `ImageData`. */
    buildPalette(image: ImageLike, k: number, options?: ClusteringOptions): Promise<Palette>;
    /**
     * The main entry's `buildSwatches`, run in this worker.
     *
     * @deprecated Removed in 5.0, where `worker.buildClustering(image)` and then `clustering.getSwatches(k)` run anywhere. In
     *     4.x that cut needs the main entry loaded on the calling thread, so keep this call until 5.0 if you use only the worker entry.
     */
    buildSwatches(image: ImageLike, k: number, options?: ClusteringOptions): Promise<Swatches>;
    /** The main entry's `quantize`, run in this worker: with a number of colours, a palette (since 4.4.0), or either. */
    quantize: {
        <Image extends SizedImage>(image: Image, k: number, options?: CountOptions): Promise<ImageResult<Image>>;
        <Image extends SizedImage>(image: Image, palette: PaletteLike, options?: PaletteMapOptions): Promise<ImageResult<Image>>;
        <Image extends SizedImage>(image: Image, colors: number | PaletteLike, options?: PaletteMapOptions): Promise<ImageResult<Image>>;
        /** @deprecated 5.0 takes an image with its size (`{ data, format, width, height }` or an `ImageData`) and has no `width` option. */
        <Image extends ImageLike>(image: Image, k: number, options?: QuantizeOptions): Promise<ImageResult<Image>>;
        /** @deprecated 5.0 takes an image with its size, has no `width` option, and matches in the palette's own space: `new Palette(bytes, space)` instead of `colorSpace`. */
        <Image extends ImageLike>(image: Image, colors: number | PaletteLike, options?: MappingOptions): Promise<ImageResult<Image>>;
    };
    /**
     * The main entry's `quantizeWithPalette`, run in this worker.
     *
     * @deprecated Use `quantize(image, palette, options)` (since 4.4.0); removed in 5.0.
     */
    quantizeWithPalette<Image extends ImageLike>(image: Image, palette: PaletteLike, options?: MappingOptions): Promise<ImageResult<Image>>;
    /** The main entry's `quantizeToIndices`, run in this worker: with a number of colours, a palette (since 4.4.0), or either. */
    quantizeToIndices: {
        (image: SizedImage, k: number, options?: CountIndexOptions): Promise<IndexedImage>;
        (image: SizedImage, palette: PaletteLike, options?: PaletteIndexMapOptions): Promise<IndexedImage>;
        (image: SizedImage, colors: number | PaletteLike, options?: PaletteIndexMapOptions): Promise<IndexedImage>;
        /** @deprecated 5.0 takes an image with its size (`{ data, format, width, height }` or an `ImageData`) and has no `width` option. */
        (image: ImageLike, k: number, options?: QuantizeIndexOptions): Promise<IndexedImage>;
        /** @deprecated 5.0 takes an image with its size, has no `width` option, and matches in the palette's own space: `new Palette(bytes, space)` instead of `colorSpace`. */
        (image: ImageLike, colors: number | PaletteLike, options?: MappingIndexOptions): Promise<IndexedImage>;
    };
    /**
     * The main entry's `quantizeToIndicesWithPalette`, run in this worker.
     *
     * @deprecated Use `quantizeToIndices(image, palette, options)` (since 4.4.0); removed in 5.0.
     */
    quantizeToIndicesWithPalette(image: ImageLike, palette: PaletteLike, options?: MappingIndexOptions): Promise<IndexedImage>;
    /**
     * Clusters `image` and keeps it, with its clustering, in the worker.
     *
     * @deprecated Removed in 5.0 with the handles (see `ClusteringHandle`), where worker calls take the image and a palette. 4.x
     *     has no way to cut in a worker without a handle, so keep using it there.
     */
    cluster<Image extends ImageLike>(image: Image, options?: ClusteringOptions): Promise<ClusteringHandle<ImageResult<Image>>>;
    /**
     * Keeps a stored clustering in the worker and gives a handle for cutting it and mapping images with it. The bytes are
     * checked and taken at the call (copied, or moved with `transfer: true`), so you may change the array at once.
     *
     * @deprecated Removed in 5.0 with the handles (see `LoadedClusteringHandle`), where a clustering cuts on any thread. 4.x
     *     has no way to cut in a worker without a handle, so keep using it there.
     */
    load(clustering: Clustering | Uint8Array): Promise<LoadedClusteringHandle>;
    /** Stops the worker. Calls still waiting are rejected, and later calls fail. */
    terminate(): Promise<void>;
    /** The same as `terminate()`, for `await using worker = createWorker()`. Present where the runtime has `Symbol.asyncDispose`. */
    [Symbol.asyncDispose](): Promise<void>;
}

/**
 * Starts a worker: a Web Worker in browsers, a worker thread in Node. It never keeps a Node process alive while idle.
 * Call `terminate()` when you are done with it (or use `await using`): its thread and memory stay until then. As a
 * safety net, a worker you dropped without terminating is stopped some time after it is garbage-collected, once no call
 * is in flight and no handle from it is left; when that happens is up to the engine.
 */
export function createWorker(options?: WorkerOptions): AgglomerativeWorker;

/** Stops the shared worker used by the exports below, rejecting calls still waiting. The next call starts a new one. */
export function terminate(): Promise<void>;

// The main entry's functions, run in one shared worker started on first use.
/**
 * The main entry's `init` for the shared worker (see `createWorker` for a worker of your own). It also takes the
 * shared worker's `script`, before any other call. It checks the options, records them and resolves, so it is safe
 * without `await`: a worker that can't start or load fails the calls that follow, not `init`.
 */
export function init(options?: SharedInitOptions): Promise<void>;
/** The main entry's `buildClustering`, run in the shared worker (see `createWorker` for a worker of your own). */
export const buildClustering: AgglomerativeWorker['buildClustering'];
/** The main entry's `buildPalette`, run in the shared worker (see `createWorker` for a worker of your own). */
export const buildPalette: AgglomerativeWorker['buildPalette'];
/**
 * The main entry's `buildSwatches`, run in the shared worker (see `createWorker` for a worker of your own).
 *
 * @deprecated Removed in 5.0, where `buildClustering(image)` and then `clustering.getSwatches(k)` run anywhere. In 4.x that
 *     cut needs the main entry loaded on the calling thread, so keep this call until 5.0 if you use only the worker entry.
 */
export const buildSwatches: AgglomerativeWorker['buildSwatches'];
/** The main entry's `quantize`, run in the shared worker (see `createWorker` for a worker of your own). */
export const quantize: AgglomerativeWorker['quantize'];
/**
 * The main entry's `quantizeWithPalette`, run in the shared worker (see `createWorker` for a worker of your own).
 *
 * @deprecated Use `quantize(image, palette, options)` (since 4.4.0); removed in 5.0.
 */
export const quantizeWithPalette: AgglomerativeWorker['quantizeWithPalette'];
/** The main entry's `quantizeToIndices`, run in the shared worker (see `createWorker` for a worker of your own). */
export const quantizeToIndices: AgglomerativeWorker['quantizeToIndices'];
/**
 * The main entry's `quantizeToIndicesWithPalette`, run in the shared worker (see `createWorker` for a worker of your own).
 *
 * @deprecated Use `quantizeToIndices(image, palette, options)` (since 4.4.0); removed in 5.0.
 */
export const quantizeToIndicesWithPalette: AgglomerativeWorker['quantizeToIndicesWithPalette'];
