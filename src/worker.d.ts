// `[Symbol.asyncDispose]` on a worker needs TypeScript's `esnext.disposable` lib (TypeScript 5.2 and newer); this
// directive pulls it in. Older TypeScript versions report it unless `skipLibCheck` is on, as it is in most setups.
/// <reference lib="esnext.disposable" />

import type { InitOptions, Engine } from './index.js';

/** The same class as the main entry's `Palette`: a `Palette` from a worker is a full value. */
export { Palette } from './index.js';

/**
 * The same class as the main entry's `Clustering`. Its cuts run in JavaScript on the calling thread and need no
 * WebAssembly, so a clustering from a worker cuts here, without a round trip and without the main entry.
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
    ImageFormat, RawImage, ImageLike, PaletteLike, PlatformImageData, ImageResult, WasmModule, ColorSpace, AlphaMode,
    DitherMethod, DitherOptions, DitherSteps, ClusteringOptions, MappingOptions, QuantizeOptions, QuantizeIndexOptions,
    PaletteOptions, PaletteIndexOptions, IndexOptions, ProgressOptions, ErrorCode, ErrorArgument, CodedError, InitOptions,
    IndexedImage, ClusteringInfo, Swatches, ChooseOptions, PaletteChoice, SavedPalette, SavedClustering, Engine,
} from './index.js';

/** Options for `createWorker`. */
export interface WorkerOptions {
    /**
     * `false` (default): images are copied to the worker. `true`: their pixel buffers are transferred instead,
     * which is faster for large images but leaves the caller's buffer detached (empty) afterwards. Only pixels that
     * are a whole buffer of their own are transferred: a view into part of a larger buffer (a subarray, a small Node
     * Buffer) is copied, so the caller's other data in that buffer is never detached.
     */
    transfer?: boolean | undefined;
    /** Where the worker gets its WebAssembly module; see `InitOptions`. It is sent as the worker's first call, repeated until it loads. */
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
 * The main entry's engine calls, run in a worker, plus `terminate`. It runs one call at a time, in order; a call
 * aborted while it waits never starts. `init` settles when the worker's module is ready, and rejects if the worker
 * can't start or load it.
 */
export interface AgglomerativeWorker extends Engine {
    /** Stops the worker. Calls still waiting are rejected, and later calls fail. */
    terminate(): Promise<void>;
    /** The same as `terminate()`, for `await using worker = createWorker()`. Present where the runtime has `Symbol.asyncDispose`. */
    [Symbol.asyncDispose](): Promise<void>;
}

/**
 * Starts a worker: a Web Worker in browsers, a worker thread in Node. It never keeps a Node process alive while idle.
 * Call `terminate()` when you are done with it (or use `await using`): its thread and memory stay until then. As a
 * safety net, a worker you dropped without terminating is stopped some time after it is garbage-collected, once no call
 * is in flight; when that happens is up to the engine.
 */
export function createWorker(options?: WorkerOptions): AgglomerativeWorker;

/** Stops the shared worker used by the exports below, rejecting calls still waiting. The next call starts a new one. */
export function terminate(): Promise<void>;

// The main entry's functions, run in one shared worker started on first use.
/**
 * The main entry's `init` for the shared worker (see `createWorker` for a worker of your own). It also takes the
 * shared worker's `script`, before any other call. It settles when the shared worker's module is ready, and rejects if
 * the worker can't start or load it.
 */
export function init(options?: SharedInitOptions): Promise<void>;
/** The main entry's `buildClustering`, run in the shared worker (see `createWorker` for a worker of your own). */
export const buildClustering: Engine['buildClustering'];
/** The main entry's `buildPalette`, run in the shared worker (see `createWorker` for a worker of your own). */
export const buildPalette: Engine['buildPalette'];
/** The main entry's `quantize`, run in the shared worker (see `createWorker` for a worker of your own). */
export const quantize: Engine['quantize'];
/** The main entry's `quantizeToIndices`, run in the shared worker (see `createWorker` for a worker of your own). */
export const quantizeToIndices: Engine['quantizeToIndices'];
/** The main entry's `chooseFrom`, run in the shared worker (see `createWorker` for a worker of your own). */
export const chooseFrom: Engine['chooseFrom'];
