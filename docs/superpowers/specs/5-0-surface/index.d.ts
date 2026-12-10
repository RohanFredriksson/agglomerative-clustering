// agglomerative-clustering 5.0 — main entry ('agglomerative-clustering')
// Shape B: values are classes with their own fields; the work is done by engine calls,
// which are the same here and on a worker.

// ─── Images ──────────────────────────────────────────────────────────────────────────
// Every image says its layout and size. A bare Uint8Array is an invalid-argument error,
// and there is no `width` option: dithering reads the image's own width.

export type ImageFormat = 'rgb' | 'rgba' | 'bgra' | 'rgbx' | 'bgrx';

interface RawImageFields {
  data: Uint8Array | Uint8ClampedArray;
  width: number;                                    // required (optional in 4.x)
  height: number;                                   // required (optional in 4.x)
}
interface RawImageWithAlpha<F extends 'rgba' | 'bgra'> extends RawImageFields {
  format: F;
  premultiplied?: boolean;                          // colours multiplied by alpha (canvas, Electron, WebGL)
}
interface RawImageWithoutAlpha<F extends 'rgb' | 'rgbx' | 'bgrx'> extends RawImageFields {
  format: F;
  premultiplied?: false;                            // no alpha to multiply by
}

// One member per format, so premultiplied: true on 'rgb' doesn't compile.
export type RawImage<F extends ImageFormat = ImageFormat> =
  F extends 'rgba' | 'bgra' ? RawImageWithAlpha<F> : F extends 'rgb' | 'rgbx' | 'bgrx' ? RawImageWithoutAlpha<F> : never;

// ImageData where the global exists (DOM lib or a canvas polyfill), else never.
export type PlatformImageData = typeof globalThis extends { ImageData: { prototype: infer T } } ? T : never;

export type ImageLike = PlatformImageData | RawImage;

// WebAssembly.Module where the global exists, else never (as in 4.x).
export type WasmModule = typeof globalThis extends { WebAssembly: { Module: { prototype: infer M } } } ? M : never;

// A mapped image comes back as the kind given: ImageData for ImageData; for a RawImage,
// an object with its own keys (format, width, height, premultiplied) and a new data.
export type ImageResult<I extends ImageLike> =
  I extends RawImage ? Omit<I, 'data'> & { data: Uint8Array }
  : I extends PlatformImageData ? PlatformImageData
  : never;

// ─── Values ──────────────────────────────────────────────────────────────────────────

export type ColorSpace = 'rgb' | 'oklab';

export class Palette {
  // bytes: flat RGB, a multiple of 3, each 0–255 (copied; nothing is coerced).
  // colorSpace: where the colours were made and are matched; default 'rgb'.
  constructor(bytes: ArrayLike<number>, colorSpace?: ColorSpace);
  // Takes back toJSON()'s output or a structured clone of a Palette (postMessage, IndexedDB).
  constructor(saved: { bytes: ArrayLike<number>; colorSpace: ColorSpace });

  readonly bytes: Uint8Array;                       // what an encoder takes
  readonly colorSpace: ColorSpace;
  readonly size: number;                            // number of colours: bytes.length / 3

  toJSON(): { bytes: number[]; colorSpace: ColorSpace };
}

export class Clustering {
  // Checks the bytes (format v2 or v3, checksum, records) or throws invalid-clustering;
  // a newer format version throws unsupported-version. Takes back a structured clone of
  // a Clustering ({ bytes }) and toJSON()'s output.
  constructor(source: Uint8Array | { bytes: Uint8Array } | SavedClustering);

  readonly bytes: Uint8Array;                       // what you store (a copy: changing it changes nothing)
  readonly formatVersion: number;                   // 2 or 3; v2 cuts palettes only
  readonly colorSpace: ColorSpace;
  readonly maxColors: number;                       // colours clustered (distinct, or groups below precision 8): the largest useful k

  // Reads: synchronous, in JavaScript, on any thread; no WebAssembly needed. A cut
  // takes microseconds at k = 16 and tens of ms at k = maxColors.
  // k above maxColors gives all maxColors colours; k below 1 is invalid-argument.
  // Colours come in split order: the palette for k + 1 is the one for k with one
  // colour split in two, so entries keep their place as k grows (not sorted by share).
  getPalette(k: number): Palette;
  getSwatches(k: number): Swatches;                 // needs v3
  getClusteringInfo(): ClusteringInfo;              // needs v3

  // Lossless, so JSON.stringify works (loggers, devtools, framework state) and the
  // constructor takes it back. A third larger than bytes: store bytes where you can.
  toJSON(): SavedClustering;
}

export interface SavedClustering {
  formatVersion: number;
  colorSpace: ColorSpace;
  maxColors: number;
  bytes: string;                                    // base64
}

// A palette to map with or choose from. A Clustering is not one (it isn't bytes).
export type PaletteLike = Palette | Uint8Array | Uint8ClampedArray | readonly number[];

export interface Swatches {
  palette: Palette;
  weights: Float64Array;                            // pixels per colour, in palette order (alpha-weighted
                                                    // by default; pixels left out by transparent don't count)
  shares: Float64Array;                             // weights / total, summing to 1
}

export interface ClusteringInfo {
  formatVersion: number;
  colorSpace: ColorSpace;
  precision: number;
  transparent: false | number;                      // the cutoff it was made with
  maxColors: number;
  totalWeight: number;
  // Per k, indexed k - 1. Errors are per channel per pixel, in squared 8-bit RGB units
  // (or squared OKLab units in an OKLab clustering), measured on the original colours.
  mse: Float64Array;                                // mse[k - 1]: of the k-colour cut
  explained: Float64Array;                          // 1 - mse[k - 1] / mse[0]: the variance kept
}

interface IndexedImageFields {
  // What an encoder writes: every colour, the transparent entry included (a GIF or
  // palette PNG holds that entry in its palette). indices index this. With a palette
  // you gave, its colours come first, in your order, unchanged and not deduplicated,
  // so index i is your colour i; the transparent entry, if any, is last.
  entries: Uint8Array;
  // The colours without the transparent entry, for mapping another image to the same
  // colours: quantizeToIndices(next, result.palette).
  palette: Palette;
  transparentIndex: number | null;                  // the transparent entry's index in `entries`
  width: number;                                    // from the image (always present now)
  height: number;
}

export type IndexedImage =                         // indexBits says which array, as in 4.x
  | (IndexedImageFields & { indexBits: 8; indices: Uint8Array })
  | (IndexedImageFields & { indexBits: 16; indices: Uint16Array })
  | (IndexedImageFields & { indexBits: 32; indices: Uint32Array });

export interface PaletteChoice {
  indices: number[];                                // exactly k positions in the palette given, ascending
  palette: Palette;                                 // their colours, in that order
}

// ─── Options ─────────────────────────────────────────────────────────────────────────
// One rule: an option is a plain value while it has one setting, and gains an object
// form when it has several (dither). Unknown keys are invalid-argument errors.

export type AlphaMode = 'weight' | 'ignore';
export type DitherMethod = 'floyd-steinberg' | 'atkinson' | 'ordered';
export type DitherSteps = 2 | 4 | 8 | 16 | 32 | 64;
export type DitherOptions =
  | { method?: 'floyd-steinberg' | 'atkinson'; strength?: number; steps?: undefined }
  | { method: 'ordered'; strength?: number; steps?: DitherSteps };

// On a page's main thread every call runs in slices of about 10 ms, giving the page a turn
// between them (about 3% more time; a call that fits in one slice never yields). In a worker
// and in Node a call runs in one go unless it has a signal or onProgress. Sliced calls on one
// thread run one at a time, in call order; a signal counts the time a call waits.
export interface ProgressOptions {
  signal?: AbortSignal;                             // rejects with signal.reason, like fetch
  onProgress?: (fraction: number) => void;          // 0 to 1, never backwards
}

// Clustering: buildClustering, buildPalette, and quantize/quantizeToIndices with a count.
export interface ClusteringOptions extends ProgressOptions {
  colorSpace?: ColorSpace;                          // clustering only now: a palette says where it matches
  precision?: number;                               // 1–8, default 8
  alpha?: AlphaMode;                                // default 'weight'
  transparent?: boolean | number;                   // leave pixels below the cutoff out (true = 128)
}

// Mapping: quantize/quantizeToIndices with a palette, and the mapping half with a count.
export interface MappingOptions extends ProgressOptions {
  dither?: boolean | number | DitherMethod | DitherOptions;
  // no colorSpace (the palette's own, or the clustering's), no width (the image's)
}

export interface IndexOptions {
  transparent?: boolean | number;                   // an entry for pixels below the cutoff
}

// The options with a palette: nothing is clustered, so the clustering options are
// `never` here (a run-time error too), which also catches them in a variable.
interface NoClusteringOptions { precision?: never; alpha?: never; colorSpace?: never }

export type QuantizeOptions = ClusteringOptions & MappingOptions;
export type QuantizeIndexOptions = QuantizeOptions & IndexOptions;
export type PaletteOptions = MappingOptions & NoClusteringOptions & { transparent?: never };
export type PaletteIndexOptions = MappingOptions & NoClusteringOptions & IndexOptions;

export interface ChooseOptions {
  colorSpace?: ColorSpace;                          // the space the search scores in; default 'rgb'
  signal?: AbortSignal;
}

export interface InitOptions {
  wasm?: string | URL | ArrayBuffer | ArrayBufferView | WasmModule;
}

// ─── Engine: the calls that cluster, map or search ───────────────────────────────────
// The same six on the main entry, on createWorker() workers and in the shared worker.

// Loads the WebAssembly module (optional: every call loads it). Every call settles when
// the module is ready, whichever call started the load; a failed load can be retried.
export function init(options?: InitOptions): Promise<void>;

export function buildClustering(image: ImageLike, options?: ClusteringOptions): Promise<Clustering>;

// buildClustering, then getPalette(k), in one call.
export function buildPalette(image: ImageLike, k: number, options?: ClusteringOptions): Promise<Palette>;

// A count clusters the image first; a palette is used as given (as in 4.4).
// A number counts as colours; with a palette, precision, alpha and transparent are errors.
export function quantize<I extends ImageLike>(image: I, k: number, options?: QuantizeOptions): Promise<ImageResult<I>>;
export function quantize<I extends ImageLike>(image: I, palette: PaletteLike, options?: PaletteOptions): Promise<ImageResult<I>>;
export function quantize<I extends ImageLike>(image: I, colors: number | PaletteLike, options?: PaletteOptions): Promise<ImageResult<I>>;

// k counts the transparent entry (256 is a full GIF); a palette gets the entry added after it.
export function quantizeToIndices(image: ImageLike, k: number, options?: QuantizeIndexOptions): Promise<IndexedImage>;
export function quantizeToIndices(image: ImageLike, palette: PaletteLike, options?: PaletteIndexOptions): Promise<IndexedImage>;
export function quantizeToIndices(image: ImageLike, colors: number | PaletteLike, options?: PaletteIndexOptions): Promise<IndexedImage>;

// The k entries of a fixed palette (threads, bricks, inks) that best represent the clustered image.
export function chooseFrom(clustering: Clustering, palette: PaletteLike, k: number, options?: ChooseOptions): Promise<PaletteChoice>;

// The six calls as one type, for code that takes either entry (a worker satisfies it).
export interface Engine {
  init(options?: InitOptions): Promise<void>;
  buildClustering: typeof buildClustering;
  buildPalette: typeof buildPalette;
  quantize: typeof quantize;
  quantizeToIndices: typeof quantizeToIndices;
  chooseFrom: typeof chooseFrom;
}

// ─── Errors ──────────────────────────────────────────────────────────────────────────

export type ErrorCode =
  | 'invalid-argument' | 'invalid-clustering' | 'unsupported-version' | 'out-of-memory'
  | 'wasm-load-failed' | 'worker-terminated' | 'worker-failed';          // 'invalid-handle' is gone

export type ErrorArgument =
  | 'image' | 'k' | 'clustering' | 'palette' | 'colorSpace' | 'options' | `options.${string}`;

// A minor release may add an error code, an image format or another name to these
// lists: switch over them with a default branch. An abort rejects with the signal's
// reason (an AbortError by default), which is not a CodedError.
export interface CodedError extends Error {
  code: ErrorCode;
  argument?: ErrorArgument;
}

export function isCodedError(value: unknown): value is CodedError;

// ─── Constants ───────────────────────────────────────────────────────────────────────

export const version: string;                       // the package version
export const formatVersion: number;                 // the stored clustering format: 3
export const errorCodes: readonly ErrorCode[];
export const colorSpaces: readonly ColorSpace[];
export const imageFormats: readonly ImageFormat[];
export const alphaModes: readonly AlphaMode[];
export const ditherMethods: readonly DitherMethod[];
export const ditherSteps: readonly DitherSteps[];
