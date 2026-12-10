// agglomerative-clustering 5.0 — main entry ('agglomerative-clustering')
// Shape B: values are classes with their own fields; the work is done by engine calls,
// which are the same here and on a worker.

// ─── Images ──────────────────────────────────────────────────────────────────────────
// Every image says its layout and size. A bare Uint8Array is an invalid-argument error,
// and there is no `width` option: dithering reads the image's own width.

export type ImageFormat = 'rgb' | 'rgba' | 'bgra' | 'rgbx' | 'bgrx';

export interface RawImage<F extends ImageFormat = ImageFormat> {
  data: Uint8Array | Uint8ClampedArray;
  format: F;
  width: number;                                    // required (optional in 4.x)
  height: number;                                   // required (optional in 4.x)
  // rgba/bgra only: colours multiplied by alpha (canvas surfaces, Electron, WebGL).
  // true on a format without alpha is invalid-argument.
  premultiplied?: F extends 'rgba' | 'bgra' ? boolean : false;
}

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
  // a newer format version throws unsupported-version. Takes a structured clone too.
  constructor(source: Uint8Array | { bytes: Uint8Array });

  readonly bytes: Uint8Array;                       // what you store
  readonly colorSpace: ColorSpace;
  readonly maxColors: number;                       // the largest k it cuts to

  // Reads: synchronous, in JavaScript, on any thread; no WebAssembly needed.
  getPalette(k: number): Palette;                   // at most k colours, in split order
  getSwatches(k: number): Swatches;                 // needs a v3 clustering
  getClusteringInfo(): ClusteringInfo;              // needs a v3 clustering

  // JSON.stringify(clustering) throws: store clustering.bytes instead.
  toJSON(): never;
}

// A palette to map with or choose from. A Clustering is not one (it isn't bytes).
export type PaletteLike = Palette | Uint8Array | Uint8ClampedArray | readonly number[];

export interface Swatches {
  palette: Palette;
  weights: Float64Array;                            // pixels per colour (alpha-weighted by default)
  shares: Float64Array;                             // weights / total, summing to 1
}

export interface ClusteringInfo {
  formatVersion: number;
  colorSpace: ColorSpace;
  precision: number;
  transparent: false | number;                      // the cutoff it was made with
  maxColors: number;
  totalWeight: number;
  mse: Float64Array;                                // mse[k - 1]: mean squared error of the k-colour cut
  explained: Float64Array;                          // share of the variance kept at each k
}

interface IndexedImageFields {
  // What an encoder writes: every colour, the transparent entry included (a GIF or
  // palette PNG holds that entry in its palette).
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

export interface ProgressOptions {
  signal?: AbortSignal;                             // rejects with signal.reason, like fetch
  onProgress?: (fraction: number) => void;          // 0 to 1, never backwards; runs the call in slices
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

export type QuantizeOptions = ClusteringOptions & MappingOptions;
export type QuantizeIndexOptions = QuantizeOptions & IndexOptions;
export type MappingIndexOptions = MappingOptions & IndexOptions;

export interface ChooseOptions {
  colorSpace?: ColorSpace;                          // the space the search scores in; default 'rgb'
  signal?: AbortSignal;
}

export interface InitOptions {
  wasm?: string | URL | ArrayBuffer | ArrayBufferView | WasmModule;
}

// ─── Engine: the calls that cluster, map or search ───────────────────────────────────
// The same seven on the main entry, on createWorker() workers and in the shared worker.

// Loads the WebAssembly module (optional: every call loads it). Every call settles when
// the module is ready, whichever call started the load; a failed load can be retried.
export function init(options?: InitOptions): Promise<void>;

export function buildClustering(image: ImageLike, options?: ClusteringOptions): Promise<Clustering>;

// buildClustering, then getPalette(k), in one call.
export function buildPalette(image: ImageLike, k: number, options?: ClusteringOptions): Promise<Palette>;

// A count clusters the image first; a palette is used as given (as in 4.4).
// A number counts as colours; with a palette, precision, alpha and transparent are errors.
export function quantize<I extends ImageLike>(image: I, k: number, options?: QuantizeOptions): Promise<ImageResult<I>>;
export function quantize<I extends ImageLike>(image: I, palette: PaletteLike, options?: MappingOptions): Promise<ImageResult<I>>;
export function quantize<I extends ImageLike>(image: I, colors: number | PaletteLike, options?: MappingOptions): Promise<ImageResult<I>>;

// k counts the transparent entry (256 is a full GIF); a palette gets the entry added after it.
export function quantizeToIndices(image: ImageLike, k: number, options?: QuantizeIndexOptions): Promise<IndexedImage>;
export function quantizeToIndices(image: ImageLike, palette: PaletteLike, options?: MappingIndexOptions): Promise<IndexedImage>;
export function quantizeToIndices(image: ImageLike, colors: number | PaletteLike, options?: MappingIndexOptions): Promise<IndexedImage>;

// The k entries of a fixed palette (threads, bricks, inks) that best represent the clustered image.
export function chooseFrom(clustering: Clustering, palette: PaletteLike, k: number, options?: ChooseOptions): Promise<PaletteChoice>;

// ─── Errors ──────────────────────────────────────────────────────────────────────────

export type ErrorCode =
  | 'invalid-argument' | 'invalid-clustering' | 'unsupported-version' | 'out-of-memory'
  | 'wasm-load-failed' | 'worker-terminated' | 'worker-failed';          // 'invalid-handle' is gone

export type ErrorArgument =
  | 'image' | 'k' | 'clustering' | 'palette' | 'colorSpace' | 'options' | `options.${string}`;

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
