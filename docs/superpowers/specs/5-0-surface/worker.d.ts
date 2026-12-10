// agglomerative-clustering 5.0 — worker entry ('agglomerative-clustering/worker')
// The same engine off the calling thread. No handles: a Clustering's reads are
// synchronous anywhere, so there is nothing to keep in the worker.

export {
  Palette, Clustering, isCodedError, version, formatVersion,
  errorCodes, colorSpaces, imageFormats, alphaModes, ditherMethods, ditherSteps,
} from 'agglomerative-clustering';
export type * from 'agglomerative-clustering';
import type * as main from 'agglomerative-clustering';
import type { InitOptions } from 'agglomerative-clustering';

// The seven engine calls, with the main entry's signatures.
export interface Engine {
  init(options?: InitOptions): Promise<void>;
  buildClustering: typeof main.buildClustering;
  buildPalette: typeof main.buildPalette;
  quantize: typeof main.quantize;
  quantizeToIndices: typeof main.quantizeToIndices;
  chooseFrom: typeof main.chooseFrom;
}

export interface WorkerOptions {
  transfer?: boolean;                               // move image buffers instead of copying them
  wasm?: InitOptions['wasm'];                       // the worker's first call, repeated until it loads
  script?: string | URL;                            // for bundlers that don't emit worker-thread.mjs
}

export interface AgglomerativeWorker extends Engine {
  terminate(): Promise<void>;
  [Symbol.asyncDispose](): Promise<void>;           // await using worker = createWorker()
}

export function createWorker(options?: WorkerOptions): AgglomerativeWorker;

// One shared worker, started on first use.
export interface SharedInitOptions extends InitOptions {
  script?: string | URL;                            // before the shared worker starts
}
export function init(options?: SharedInitOptions): Promise<void>;
export const buildClustering: Engine['buildClustering'];
export const buildPalette: Engine['buildPalette'];
export const quantize: Engine['quantize'];
export const quantizeToIndices: Engine['quantizeToIndices'];
export const chooseFrom: Engine['chooseFrom'];
export function terminate(): Promise<void>;         // stops the shared worker
