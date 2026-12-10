/**
 * How pixel bytes are laid out:
 * - `'rgb'`: 3 bytes per pixel, red, green, blue.
 * - `'rgba'`, `'bgra'`: 4 bytes, with alpha last, straight unless the image object says `premultiplied: true` (canvas
 *   surfaces, Electron's `toBitmap()`). BGRA is the order of Windows bitmaps and Electron's `nativeImage`.
 * - `'rgbx'`, `'bgrx'`: 4 bytes whose last is padding, not alpha (Windows `BI_RGB` bitmaps, WebCodecs `'BGRX'`, ffmpeg
 *   `bgr0`): every pixel is opaque, and mapped output writes 255 there.
 *
 * Mapped images come back in the input's format; palettes are RGB whatever it is. New formats can come in a minor release,
 * so take the names from `imageFormats` rather than spelling them out.
 */
export type ImageFormat = 'rgb' | 'rgba' | 'bgra' | 'rgbx' | 'bgrx';

/**
 * What went wrong, on the `code` of every error this library throws (the message is for people and may change):
 * `invalid-argument` (image, k, options or palette), `invalid-clustering`, `unsupported-version` (a clustering from a
 * newer format version or one using a colour space it doesn't know, or an older one that lacks what was asked for),
 * `out-of-memory`, `wasm-load-failed` (the WebAssembly module could not be loaded or compiled: a missing or blocked file, a
 * browser without SIMD, or a `.wasm` from another version of the library), and in the worker entry
 * `worker-terminated`, `worker-failed` (the worker could not start, crashed, or runs a script from another version of the
 * package) and `invalid-handle`.
 */
export type ErrorCode = 'invalid-argument' | 'invalid-clustering' | 'unsupported-version' | 'out-of-memory' | 'wasm-load-failed'
    | 'worker-terminated' | 'worker-failed' | 'invalid-handle';

/**
 * Which argument an error is about, for programs (the message is for people and may change): the image, `k`, the
 * clustering or palette, the options object as a whole, or one option as `options.<name>` (for example
 * `'options.colorSpace'`). `colorSpace` is the second argument of `new Palette(source, colorSpace)`.
 */
export type ErrorArgument = 'image' | 'k' | 'clustering' | 'palette' | 'colorSpace' | 'options' | `options.${string}`;

/** An `Error` thrown by this library. There is no class to test with `instanceof`: use `isCodedError`, or check `code`. */
export interface CodedError extends Error {
    code: ErrorCode;
    /**
     * Which argument the error is about, when it is about one (most `invalid-argument`, `invalid-clustering` and
     * `unsupported-version` errors), so a form can point at the right field. Absent otherwise (a failed load, running
     * out of memory, the worker's state).
     */
    argument?: ErrorArgument;
}

/** Every `ErrorCode`, in a frozen array: for code that forwards or lists them (a wrapper package, an IPC bridge). */
export const errorCodes: readonly ErrorCode[];

/** Every colour space, as a frozen list: narrow a string with `colorSpaces.find((c) => c === value)`. */
export const colorSpaces: readonly ColorSpace[];

/** Every image format, as a frozen list. A minor release may add one, as it may add an error code. */
export const imageFormats: readonly ImageFormat[];

/** Every alpha mode, as a frozen list. */
export const alphaModes: readonly AlphaMode[];

/**
 * Every dither method, as a frozen list: for building a choice from them, or narrowing a string from a form with
 * `ditherMethods.find((m) => m === value)`.
 */
export const ditherMethods: readonly DitherMethod[];

/** Every step count ordered dithering takes, as a frozen list: narrow a number with `ditherSteps.find((s) => s === value)`. */
export const ditherSteps: readonly DitherSteps[];

/**
 * Whether `value` is one of this library's errors: something with a string `message` and a `code` from `errorCodes`.
 * Unlike checking `code` alone, it is false for Node's own errors (`'ENOENT'`) and for an abort (the signal's reason).
 * It also accepts a plain object with those fields, which is what an error becomes after Electron's IPC or a
 * `postMessage`; such an object has no `stack`, and is not an `instanceof Error`.
 */
export function isCodedError(value: unknown): value is CodedError;

/**
 * RGBA or BGRA bytes. `premultiplied: true` says the colours are multiplied by alpha (canvas, Electron, WebGL).
 * Internal: name it through `RawImage<'rgba'>` or `RawImage<'bgra'>`.
 */
interface RawImageWithAlpha<F extends 'rgba' | 'bgra' = 'rgba' | 'bgra'> {
    data: Uint8Array | Uint8ClampedArray;
    format: F;
    /** Width in pixels. Optional in 4.x (5.0 requires it, and a call without it is deprecated); used for dithering, and copied to `quantize*` results. */
    width?: number | undefined;
    /** Height in pixels. Optional in 4.x (5.0 requires it, and a call without it is deprecated); copied to `quantize*` results. */
    height?: number | undefined;
    /**
     * The colours are multiplied by alpha (what a canvas surface, Electron's `toBitmap()`, WebGL and Cairo hold). They are
     * read as straight colours (divided by alpha), and `quantize*` gives the mapped colours back multiplied, copied as
     * given: the result has the same `premultiplied` as the input. For a straight destination (`ImageData`, PNG encoders),
     * use `quantizeToIndices` and write palette colours with the input's alpha; un-premultiplying the output loses colour. The guides' "Straight pixels from a premultiplied source" has the loop.
     */
    premultiplied?: boolean | undefined;
}

/**
 * Formats without alpha. `premultiplied: false` says nothing; `true` is rejected at run time (there is no alpha).
 * Internal: name it through `RawImage<'rgb'>`, `RawImage<'rgbx'>` or `RawImage<'bgrx'>`.
 */
interface RawImageWithoutAlpha<F extends 'rgb' | 'rgbx' | 'bgrx' = 'rgb' | 'rgbx' | 'bgrx'> {
    data: Uint8Array | Uint8ClampedArray;
    format: F;
    /** Width in pixels. Optional in 4.x (5.0 requires it, and a call without it is deprecated); used for dithering, and copied to `quantize*` results. */
    width?: number | undefined;
    /** Height in pixels. Optional in 4.x (5.0 requires it, and a call without it is deprecated); copied to `quantize*` results. */
    height?: number | undefined;
    /** Accepted as `false` on any format and does nothing here; `true` is an `invalid-argument` error, since there is no alpha. */
    premultiplied?: boolean | undefined;
}

/**
 * An image as raw bytes with an explicit layout: for RGB or BGRA data, a `Uint8ClampedArray`, or Node, where there is no
 * `ImageData`. `RawImage<'bgra'>` is one format. Functions that return an image give back an object with the input's own
 * keys (`format`, and `width`, `height` and `premultiplied` when given) and a new `data`.
 */
export type RawImage<F extends ImageFormat = ImageFormat> =
    F extends 'rgba' | 'bgra' ? RawImageWithAlpha<F> : F extends 'rgb' | 'rgbx' | 'bgrx' ? RawImageWithoutAlpha<F> : never;

/**
 * The platform's `ImageData` class where the global exists (the DOM lib, or typings for a canvas polyfill), and `never`
 * where it doesn't, so these declarations compile with or without the DOM lib, in browser and Node-only projects.
 */
export type PlatformImageData = typeof globalThis extends { ImageData: { prototype: infer T } } ? T : never;

/**
 * What a function that returns an image gives back for the input it was given: the same kind of thing. For an image
 * object, one with the input's own keys and a new `data: Uint8Array`.
 */
export type ImageResult<I extends ImageLike> =
    I extends Uint8Array ? Uint8Array
    : I extends RawImage ? Omit<I, 'data'> & { data: Uint8Array }
    : I extends PlatformImageData ? PlatformImageData
    : never;

/**
 * Raw RGBA bytes, `ImageData`, or `{ data, format }`. Functions that return an image give back the same kind. 5.0 takes
 * only an `ImageData` or a `RawImage` with `width` and `height`: since 4.5.0 a call given a bare `Uint8Array` or an image
 * object without its size resolves to a deprecated overload, so editors strike it through.
 */
export type ImageLike = Uint8Array | PlatformImageData | RawImage;

/** An image as 5.0 takes it: `ImageData`, or a `RawImage` with `width` and `height`. Internal: the image the overloads that aren't deprecated take. */
type SizedImage = PlatformImageData | (RawImage & { width: number; height: number });

/** `WebAssembly.Module` where the global exists, else `never` (see `PlatformImageData`). */
export type WasmModule = typeof globalThis extends { WebAssembly: { Module: { prototype: infer M } } } ? M : never;

declare const clusteringBrand: unique symbol;

/**
 * A palette: flat RGB bytes (`[r, g, b, r, g, b, …]`) that also know the colour space they were made in. It is an
 * ordinary `Uint8Array` (its `constructor` is `Uint8Array`, so `toEqual(new Uint8Array(…))` in a test passes) with a
 * hidden `colorSpace` tag, so everything that takes bytes (indexing, `length`, `subarray`, encoders, files) takes it.
 * What the tag adds: `quantize(image, palette)` and `quantizeToIndices(image, palette)` match pixels in a palette's own space
 * unless you name another, so a palette made with `colorSpace: 'oklab'` is mapped the way it was made without you
 * having to remember. Every function here that returns a palette returns this. `slice`, `subarray` and structured
 * clones (`postMessage`, storage) give plain `Uint8Array`s without the tag, matched in RGB unless you say otherwise;
 * `new Palette(bytes, 'oklab')` makes one by hand, and `value instanceof Palette` tells.
 */
export class Palette extends Uint8Array {
    /**
     * `source` is bytes (a `Uint8Array`, `Uint8ClampedArray` or plain array of integers 0-255, copied) or a length, whole colours
     * either way (a multiple of 3). It is checked like any palette passed to a function: nothing is coerced into a byte, so
     * `invalid-argument` for `[300, 0, 0]`, a string, or a length that isn't a multiple of 3.
     */
    constructor(bytes: ArrayLike<number>, colorSpace?: ColorSpace);
    /**
     * A palette from bytes, as above, or an empty one of `source` bytes.
     *
     * @deprecated A length, or no argument, is removed in 5.0, whose `Palette` is made from bytes only: pass the bytes,
     *     `new Palette(new Uint8Array(3 * colours), space)` for zeros.
     */
    constructor(source?: ArrayLike<number> | number, colorSpace?: ColorSpace);
    /** The space the colours were made in: how they should be matched. `'rgb'` for a palette built from plain bytes. */
    readonly colorSpace: ColorSpace;
}

/**
 * The bytes of a clustering, as `buildClustering` returns them: an opaque `Uint8Array` (tagged, like `Palette`) that you can
 * store (a file, IndexedDB, next to the image) and cut to a palette of any size later. It is a type of its own, so a
 * clustering can't be passed where a palette goes (or the other way round): TypeScript says so, and at run time a
 * `Clustering` given as a palette is rejected, with no guessing about its bytes. Stored bytes come back as a plain
 * `Uint8Array`, which functions still accept at run time; `new Clustering(bytes)` gives them the type back (TypeScript
 * wants it) and checks they are a clustering.
 *
 * It has methods for the cluster-once workflow: `clustering.getPalette(k)` cuts a palette from it, and
 * so on. They run on the calling thread with the main entry, so in a worker-only app they compile but reject with
 * `wasm-load-failed`. They exist only on values from this library or `new Clustering(bytes)`: slices and clones are plain
 * bytes, and a cast (`bytes as Clustering`) or a `structuredClone` keeps the type without them: wrap those with
 * `new Clustering(bytes)`.
 */
export class Clustering extends Uint8Array {
    /**
     * Bytes (a `Uint8Array`, `Uint8ClampedArray` or plain array of integers 0-255, copied), or a view of a buffer. Throws
     * `invalid-clustering` unless they are a clustering: a number, or anything that isn't bytes, is refused rather than coerced.
     */
    constructor(bytes: Uint8Array);
    /**
     * Bytes as a `Uint8ClampedArray` or a plain array, copied.
     *
     * @deprecated 5.0's `Clustering` takes a `Uint8Array`: wrap the bytes, `new Clustering(new Uint8Array(bytes))`.
     */
    constructor(bytes: Uint8Array | Uint8ClampedArray | readonly number[]);
    /**
     * A view of `length` bytes of `buffer` from `byteOffset`.
     *
     * @deprecated 5.0's `Clustering` takes a `Uint8Array`: `new Clustering(new Uint8Array(buffer, byteOffset, length))`.
     */
    constructor(buffer: ArrayBufferLike, byteOffset?: number, length?: number);
    /** Only a type: what makes a `Clustering` different from a palette or other bytes to the compiler. */
    readonly [clusteringBrand]: true;
    /** The k-colour palette of this clustering. Takes no options. Runs on the calling thread, with the main entry. */
    getPalette(this: Clustering, k: number): Promise<Palette>;
    /** Palette, weights and shares of the k-colour cut. Needs a 3.x clustering. Runs on the calling thread, with the main entry. */
    getSwatches(this: Clustering, k: number): Promise<Swatches>;
    /** The error curve and totals of this clustering. Needs a 3.x clustering. Runs on the calling thread, with the main entry. */
    getClusteringInfo(this: Clustering): Promise<ClusteringInfo>;
    /**
     * Maps `image` to this clustering's k-colour palette, returning the image's type. Runs on the calling thread, with the main entry.
     *
     * @deprecated Removed in 5.0: use `quantize(image, await clustering.getPalette(k), options)`, which maps the same (the
     *     palette carries the clustering's colour space).
     */
    quantize<I extends ImageLike>(this: Clustering, image: I, k: number, options?: MappingOptions): Promise<ImageResult<I>>;
    /**
     * Maps `image` to this clustering's k-colour palette as palette indices. Runs on the calling thread, with the main entry.
     *
     * @deprecated Removed in 5.0, where a GIF from a stored clustering cuts `k - 1` colours and `quantizeToIndices(image,
     *     palette, { transparent })` adds the entry. docs/migrating.md has a function that gives exactly this method's result.
     */
    quantizeToIndices(this: Clustering, image: ImageLike, k: number, options?: MappingIndexOptions): Promise<IndexedImage>;
    /**
     * Chooses the k entries of `palette` that best represent the clustered image: their positions and colours. Runs on the calling thread, with the main entry.
     *
     * @deprecated In 5.0 a function of both entries, `chooseFrom(clustering, palette, k, options)`; 4.x has no other form.
     */
    chooseFrom(this: Clustering, palette: PaletteLike, k: number, options?: ChooseOptions): Promise<PaletteChoice>;
}

/** Options of `clustering.chooseFrom`. */
export interface ChooseOptions {
    /** The space the search measures distance in: 'rgb' (default) or 'oklab'. It doesn't follow the clustering's space. */
    colorSpace?: ColorSpace | undefined;
    signal?: AbortSignal | undefined;
}

/** What `clustering.chooseFrom` returns. */
export interface PaletteChoice {
    /** Exactly k positions in the palette given, ascending: no ranking (count the mapped pixels for a legend). */
    indices: number[];
    /** The chosen colours, in the order of `indices`: map with it, and index s of the result is entry indices[s]. */
    palette: Palette;
}

/** What is not a clustering: a `Clustering` is not accepted where a palette is. */
type NotClustering = { readonly [clusteringBrand]?: never };

/**
 * A palette to map with: a `Palette` (which knows its colour space), flat RGB bytes as a plain `Uint8Array` or
 * `Uint8ClampedArray` (matched in RGB unless you name a space), or a plain array of integers from 0 to 255. Not a
 * `Clustering`.
 */
export type PaletteLike = (Palette | Uint8Array | Uint8ClampedArray | readonly number[]) & NotClustering;

/** The space colours are clustered and matched in. */
export type ColorSpace = 'rgb' | 'oklab';

/** How pixel opacity affects clustering. */
export type AlphaMode = 'weight' | 'ignore';

/**
 * Cancelling a call: the base of `ProgressOptions`, which every function that takes an image has.
 *
 * @deprecated Removed in 5.0: name `ProgressOptions`, which has `signal` too.
 */
export interface CancelOptions {
    /**
     * Cancels the call. A call given a `signal` clusters and maps in slices of about 10 ms and checks the signal
     * between them, so an abort takes effect within a slice, not after the whole call. It rejects with the signal's
     * `reason` (an `AbortError` by default), like `fetch`; note that it is that reason that is thrown, so it has the
     * signal's own `name`, not an `ErrorCode`. A signal that is already aborted does no work. The call's result is the
     * same as without a signal. In the worker entry the worker stops working on the call too, and a call still waiting
     * its turn never starts.
     */
    signal?: AbortSignal | undefined;
}

/** Cancelling a long call and watching its progress, for every function that takes an image. Both are optional and can be used apart. */
export interface ProgressOptions extends CancelOptions {
    /**
     * Called with the fraction done, from 0 to 1, as the call runs: between slices (about every 10 ms; a small image
     * may report only 0 and 1), never going backwards, ending with 1. It is approximate and not linear in time. Giving
     * it also makes the call run in slices, so other tasks (such as painting) get a turn while it works.
     */
    onProgress?: ((progress: number) => void) | undefined;
}

/** Options for building the colour hierarchy: `buildClustering`, `buildPalette`, and the clustering half of `quantize` and `quantizeToIndices`. */
export interface ClusteringOptions extends ProgressOptions {
    /**
     * `'rgb'` (default) minimises squared sRGB error, which is what MSE/PSNR measure.
     * `'oklab'` clusters in OKLab. Neither is better everywhere: see "Choosing a colour space" in docs/api.md.
     */
    colorSpace?: ColorSpace | undefined;
    /**
     * Bits per channel, 1-8 (default 8: every distinct colour is clustered exactly). Lower values group colours
     * that share their top bits before clustering, at their mean colour, which bounds the time spent on images
     * with very many distinct colours. 6 is a good choice for large photos.
     */
    precision?: number | undefined;
    /**
     * How pixels of an image with alpha (RGBA or BGRA) count. `'weight'` (default): in proportion to their opacity, so fully transparent pixels are
     * ignored and semi-transparent ones count partially. `'ignore'`: every pixel counts fully, as in 1.x. Clustering only:
     * mapping still treats alpha-0 pixels as transparent, so for bytes whose fourth byte isn't alpha use `'rgbx'`/`'bgrx'`.
     */
    alpha?: AlphaMode | undefined;
    /**
     * `false` (default), `true`, or an alpha cutoff from 1 to 255 (`true` means 128), for images with alpha (RGBA or BGRA): pixels with alpha
     * below the cutoff don't exist as far as the palette is concerned. They are left out of clustering, and the rest count
     * whole instead of by opacity (so it replaces `alpha` for this call). That is the model of indexed output (GIF, palette
     * PNG), and it gives the same palette everywhere: `buildPalette(image, k, { transparent })` is the palette
     * `quantizeToIndices(image, k, { transparent })` uses, apart from that function's extra transparent entry.
     * Cluster with it to get the palette you will map with (see `IndexOptions.transparent`). The cutoff is recorded in the
     * clustering (see `ClusteringInfo.transparent`), and `clustering.quantizeToIndices(image, k)` uses it unless you name one.
     * It replaces `alpha` (with a cutoff, pixels count whole or not at all), so giving both is an `invalid-argument` error.
     */
    transparent?: boolean | number | undefined;
}

/**
 * How dithering spreads the difference between a pixel and its palette colour.
 * - `'floyd-steinberg'`: error diffusion, the most accurate for still images (what `dither: true` means).
 * - `'atkinson'`: error diffusion that passes on only 3/4 of the error, for a lighter, higher-contrast look.
 * - `'ordered'`: a fixed 8x8 pattern, so a pixel's colour depends only on its own colour and position: still areas of
 *   an animation stay still from frame to frame.
 */
export type DitherMethod = 'floyd-steinberg' | 'atkinson' | 'ordered';

/**
 * The step counts ordered dithering takes: the counts that divide the 64 cells of its 8x8 pattern evenly. Narrow a
 * number to it with the exported list: `ditherSteps.find((s) => s === value)`.
 */
export type DitherSteps = 2 | 4 | 8 | 16 | 32 | 64;

/**
 * The full form of the `dither` option. `strength` (0 to 1, default 1) scales how much of the error is spread; 0 is no
 * dithering. `steps` is for `'ordered'` only: how many pattern cells each colour's mix is spread over, so two colours
 * blend in `steps + 1` shades. The default is 64 for a palette of two colours and 16 otherwise; each doubling about
 * doubles the time.
 */
export type DitherOptions =
    | { method?: 'floyd-steinberg' | 'atkinson' | undefined; strength?: number | undefined; steps?: undefined }
    | { method: 'ordered'; strength?: number | undefined; steps?: DitherSteps | undefined };

/** Options for mapping pixels to a palette: `clustering.quantize`, `quantize(image, palette)` (and the deprecated `quantizeWithPalette`), and the mapping half of `quantize(image, k)` and `quantizeToIndices(image, k)`. With `signal` or `onProgress`, mapping runs in slices, as clustering does. */
export interface MappingOptions extends ProgressOptions {
    /**
     * The space pixels are matched to their nearest palette colour in. The default is the space the colours were made in:
     * the clustering's in `clustering.quantize`, a `Palette`'s own in `quantize(image, palette)` and
     * `quantizeToIndices(image, palette)`; `'rgb'` for plain bytes, and in `quantize(image, k)` and
     * `quantizeToIndices(image, k)`, which match in the space they cluster in. 5.0 removes it from mapping (a palette says
     * where it matches: `new Palette(bytes, space)`); since 4.5.0 a call that maps to a palette and names it resolves to a
     * deprecated overload. With a count it stays: it is the space `quantize(image, k)` clusters in.
     */
    colorSpace?: ColorSpace | undefined;
    /**
     * Dithering: `false` (default); `true` or a strength from 0 to 1 for Floyd-Steinberg error diffusion; a method name
     * (`'floyd-steinberg'`, `'atkinson'`, `'ordered'`); or a {@link DitherOptions} object, which the other forms are
     * shorthands for. A strength of 0 is no dithering. Dithering needs the image width (not at strength 0): taken from
     * `ImageData` or `RawImage.width`, or given as `width`. See "Choosing a dither method" in docs/api.md.
     */
    dither?: boolean | number | DitherMethod | DitherOptions | undefined;
    /**
     * Image width in pixels, for dithering a `Uint8Array` or a `RawImage` without `width`. An image that has its own
     * `width` (`ImageData`, or a `RawImage` with one) must agree with it: a different value is an `invalid-argument` error.
     *
     * @deprecated Removed in 5.0, where every image says its size: pass `{ data, format, width, height }`.
     */
    width?: number | undefined;
}

/** Clustering and mapping options together, for `quantize`, which does both. */
export type QuantizeOptions = ClusteringOptions & MappingOptions;

/** Options that only the `quantizeToIndices*` functions take. */
export interface IndexOptions {
    /**
     * `false` (default): every pixel gets the index of its nearest colour, whatever its alpha.
     * `true`, or an alpha cutoff from 1 to 255 (`true` means 128): if the image has alpha (RGBA or BGRA) and has pixels with alpha
     * below the cutoff, they get an extra entry appended after the palette (black, taking no part in matching), as
     * GIFs and palette PNGs expect; its index is the result's `transparentIndex`. Every other pixel is shown fully
     * opaque in its nearest colour. `k` counts that entry, so `k = 256` gives at most 256 entries (255 colours and the
     * transparent one) and 8-bit indices, the limit of a GIF or palette PNG; at least one colour is kept when any pixel is visible (an image with none gives just the transparent entry). Where
     * this function builds the palette itself it also leaves the pixels below the cutoff out of clustering (see
     * `ClusteringOptions.transparent`), so its palette is `buildPalette(image, k - 1, { transparent })`'s. With a palette
     * you supply (`quantizeToIndices(image, palette)`) there is no `k`: the entry is added to your palette as it is. In
     * `clustering.quantizeToIndices` the default is the cutoff the clustering was made with.
     */
    transparent?: boolean | number | undefined;
}

/** The options of `quantizeToIndices`: clustering, mapping and indexed-output options. */
export type QuantizeIndexOptions = QuantizeOptions & IndexOptions;
/**
 * The options of `clustering.quantizeToIndices` and `quantizeToIndices(image, palette)`: mapping and indexed-output options.
 *
 * @deprecated Removed in 5.0, where the palette form's options are named `PaletteIndexOptions` (these, without
 *     `colorSpace` and `width`). In 4.x, write `MappingOptions & IndexOptions`.
 */
export type MappingIndexOptions = MappingOptions & IndexOptions;

// The options of the overloads that aren't deprecated: what 5.0 takes. Internal.
/** `QuantizeOptions` without `width`. Internal. */
type CountOptions = Omit<QuantizeOptions, 'width'>;
/** `QuantizeIndexOptions` without `width`. Internal. */
type CountIndexOptions = Omit<QuantizeIndexOptions, 'width'>;
/** `MappingOptions` without `colorSpace` and `width`: a palette says where it matches. Internal. */
type PaletteMapOptions = Omit<MappingOptions, 'colorSpace' | 'width'>;
/** `MappingIndexOptions` without `colorSpace` and `width`. Internal. */
type PaletteIndexMapOptions = Omit<MappingOptions & IndexOptions, 'colorSpace' | 'width'>;

interface IndexedImageFields {
    /**
     * Flat RGB bytes, one entry per index, including the transparent entry if there is one. Empty for an image with no
     * pixels. An image with pixels but no visible colour has a single black entry, or with `transparent`, just
     * the transparent entry. A `Palette`, so it carries the colour space it was matched in. This is what an encoder wants
     * (a GIF or palette PNG has the transparent entry in its palette); to map with these colours again, use `colors`
     * (`palette` in 5.0).
     *
     * @deprecated Read `entries`, the same bytes (since 4.5.0). In 5.0 `palette` means what `colors` holds here, the
     *     colours without the transparent entry, so an encoder that reads `palette` would lose that entry.
     */
    palette: Palette;
    /**
     * Every entry an encoder writes, one per index, the transparent entry included: the same bytes as `palette`, under
     * the name 5.0 gives them (since 4.5.0). A `Palette`, in the colour space it was matched in.
     */
    entries: Palette;
    /**
     * The colours without the transparent entry: `palette` when there is none (`transparentIndex` is `null`), else
     * `palette` up to that entry. Pass it to `quantizeToIndices(image, colors)` to map another image with the same colours, so the
     * transparent entry isn't mistaken for a black colour and added twice.
     *
     * @deprecated Renamed `palette` in 5.0; 4.x has no other name for it. Move readers of `palette` to `entries` first.
     */
    colors: Palette;
    /** The index of the entry for fully transparent pixels, or `null` if there is none. */
    transparentIndex: number | null;
    /** Copied from the input, when it is `ImageData` or a `RawImage` with `width`. */
    width?: number | undefined;
    /** Copied from the input, when it is `ImageData` or a `RawImage` with `height`. */
    height?: number | undefined;
}

/**
 * One palette index per pixel in `indices`: a `Uint8Array` up to 256 palette entries, a `Uint16Array` up to 65536, else a
 * `Uint32Array`. `indexBits` says which (8, 16 or 32), and checking it narrows `indices` to that array type. The palette
 * is straight even for a premultiplied input: indexed output has no partial alpha, so there is nothing to premultiply.
 */
export type IndexedImage =
    | (IndexedImageFields & { indexBits: 8; indices: Uint8Array })
    | (IndexedImageFields & { indexBits: 16; indices: Uint16Array })
    | (IndexedImageFields & { indexBits: 32; indices: Uint32Array });

/** Options for `init`, and for `createWorker` (which passes `wasm` on to its worker). */
export interface InitOptions {
    /**
     * Where to get the WebAssembly module, for CDNs, strict CSPs and runtimes that can't fetch or compile it from its
     * default place next to the package's script (Cloudflare Workers, for instance). One of:
     * - a URL or path string, or a `URL`, to the `clustering.wasm` file;
     * - its bytes, as an `ArrayBuffer` or a typed array;
     * - an already compiled `WebAssembly.Module`.
     */
    wasm?: string | URL | ArrayBuffer | ArrayBufferView | WasmModule | undefined;
}

/** The version of this library, as in its `package.json` (for example `'3.0.0'`). The WebAssembly module checks it matches its own when it loads. */
export const version: string;

/**
 * The version of the data this library stores: the format of the clusterings `buildClustering` writes (`clustering.getClusteringInfo()`
 * reports a clustering's own as its `formatVersion`). One integer for the library's stored data, unrelated to `version`: it
 * changes only when the stored format does, so a new release that keeps the format keeps this number, and a minor release
 * may raise it. Every earlier format from 2 on stays readable (see `clustering.getClusteringInfo()` for what 2.x clusterings lack).
 */
export const formatVersion: number;

/**
 * Loads the WebAssembly module. Every other function does it on first use, so calling `init` is optional, except to
 * say where the module is (`wasm`), which must come before any other call. The first load that succeeds wins; a
 * failed one can be retried.
 */
export function init(options?: InitOptions): Promise<void>;

/**
 * Builds the colour hierarchy for an image: the expensive step, done once. The result is a `Clustering` (opaque bytes) you can
 * cache or store next to the image. Cut it to a palette of any size with `clustering.getPalette(k)`, and map pixels
 * with `quantize(image, palette)`. An image with no visible pixels gives a clustering that cuts to an empty palette.
 */
export function buildClustering(image: SizedImage, options?: ClusteringOptions): Promise<Clustering>;
/**
 * `buildClustering` for an image without its size: a bare `Uint8Array` (read as RGBA) or a `RawImage` without `width` and `height`.
 *
 * @deprecated 5.0 takes an image with its size: `{ data, format, width, height }` or an `ImageData`.
 */
export function buildClustering(image: ImageLike, options?: ClusteringOptions): Promise<Clustering>;

/**
 * A palette of at most `k` colours for `image` (fewer if it has fewer distinct colours), as flat RGB bytes in split
 * order (see `clustering.getPalette(k)`). It clusters the image each time: to try several sizes, call `buildClustering`
 * once and cut it.
 *
 * @param k The most palette entries in the result (`k` means this in every function). A flat palette has no transparent
 *     entry, so its entries are all colours. Fewer come back when the image has fewer distinct colours.
 */
export function buildPalette(image: SizedImage, k: number, options?: ClusteringOptions): Promise<Palette>;
/**
 * `buildPalette` for an image without its size: a bare `Uint8Array` (read as RGBA) or a `RawImage` without `width` and `height`.
 *
 * @deprecated 5.0 takes an image with its size: `{ data, format, width, height }` or an `ImageData`.
 */
export function buildPalette(image: ImageLike, k: number, options?: ClusteringOptions): Promise<Palette>;

/**
 * A palette with how much of the image each of its colours covers, for swatches with percentages. The three arrays come
 * from one cut of one clustering, so they line up by construction: entry `i` of each describes the same colour.
 * For hex strings and the largest share first, copy the function in the guides:
 * https://github.com/RohanFredriksson/agglomerative-clustering/blob/master/docs/guides.md#heaviest-first
 */
export interface Swatches {
    /** The colours in split order, exactly what `clustering.getPalette(k)` gives for the same `k`. */
    palette: Palette;
    /**
     * Pixels per colour, counted as in clustering: by default fully transparent pixels count 0 and partly transparent ones
     * in proportion to their opacity; with `alpha: 'ignore'` every pixel counts 1; with `transparent`, pixels below the
     * cutoff count 0 and the rest 1. They sum to the image's visible weight.
     */
    weights: Float64Array;
    /** Each colour's share of the visible weight, from 0 to 1. They sum to 1 (they are empty for an image with no visible pixels). */
    shares: Float64Array;
}

/**
 * The palette for `image` at `k` colours with each colour's weight and share: one call for swatches with percentages.
 * It clusters the image each time; if you already have a clustering, use `clustering.getSwatches(k)`.
 *
 * @deprecated Removed in 5.0: use `(await buildClustering(image, options)).getSwatches(k)`, which gives the same swatches.
 * @param k The most palette entries in the result (`k` means this in every function). A flat palette has no transparent
 *     entry, so its entries are all colours. Fewer come back when the image has fewer distinct colours.
 */
export function buildSwatches(image: ImageLike, k: number, options?: ClusteringOptions): Promise<Swatches>;

/** What a clustering holds (`clustering.getClusteringInfo()`). */
export interface ClusteringInfo {
    /**
     * The format of the clustering's bytes: the data version (compare it with the exported `formatVersion`, the one this
     * build writes), not the library's `version`. 3 for a clustering from 3.x; a later minor release may write a higher one.
     */
    formatVersion: number;
    colorSpace: ColorSpace;
    /** Bits per channel it was clustered with. */
    precision: number;
    /**
     * The alpha cutoff (1-255) the clustering was made with (`transparent` in `ClusteringOptions`), or `false` for none. It is
     * the default `transparent` of `clustering.quantizeToIndices`, so clustering and mapping agree unless you name another.
     */
    transparent: false | number;
    /** The largest palette it can be cut to: its number of distinct clustered colours (fewer than the image's own when `precision` is below 8). */
    maxColors: number;
    /** Total weight in pixels (opacity-weighted). */
    totalWeight: number;
    /**
     * `mse[k - 1]` is the mean squared error per channel of the k-colour clustering: each pixel's squared
     * distance to its cluster's colour, weighted as in clustering, in 8-bit RGB values (`'rgb'`) or OKLab units
     * (`'oklab'`). `mse[0]` is the image's variance. At `precision: 8`, `mse[maxColors - 1]` is 0; with a lower
     * precision it is the error that grouping colours discarded, which is recorded and included. It is an estimate,
     * computed from merge costs on integer-rounded colours. Mapping pixels to their nearest palette colour usually
     * lowers it by 10-15%.
     */
    mse: Float64Array;
    /**
     * `explained[k - 1]` is the share of the image's variance the k-colour clustering keeps, `1 - mse[k - 1] /
     * mse[0]`: 0 for one colour, rising to 1 at `maxColors`, and 1 throughout for an image of a single colour. It has no
     * units, so a target such as `0.99` means the same in `'rgb'` and `'oklab'`.
     */
    explained: Float64Array;
}

/**
 * Reduces `image` to at most `k` colours and returns the mapped image as the same kind of thing you gave: a `Uint8Array`
 * for a `Uint8Array`, `ImageData` for `ImageData`, an object with the same `format` for a `RawImage` (`ImageResult`; a
 * value typed as the union `ImageLike` gives the union). Each pixel keeps its own alpha.
 *
 * @param k The most palette entries in the result (`k` means this in every function). A flat palette has no transparent
 *     entry, so its entries are all colours. Fewer come back when the image has fewer distinct colours.
 */
export function quantize<I extends SizedImage>(image: I, k: number, options?: CountOptions): Promise<ImageResult<I>>;
/**
 * Maps each pixel of `image` to its nearest colour in `palette` (since 4.4.0; what `quantizeWithPalette` does, and the form
 * 5.0 keeps). Nothing is clustered, so `precision`, `alpha` and `transparent` are errors here. The palette says where it
 * matches (a `Palette`'s own space, RGB for plain bytes).
 */
export function quantize<I extends SizedImage>(image: I, palette: PaletteLike, options?: PaletteMapOptions): Promise<ImageResult<I>>;
/** Either form, for a value typed as a count or a palette: only the options both forms take. */
export function quantize<I extends SizedImage>(image: I, colors: number | PaletteLike, options?: PaletteMapOptions): Promise<ImageResult<I>>;
/**
 * `quantize` with a count, for an image without its size or with the `width` option.
 *
 * @deprecated 5.0 takes an image with its size (`{ data, format, width, height }` or an `ImageData`) and has no `width` option.
 */
export function quantize<I extends ImageLike>(image: I, k: number, options?: QuantizeOptions): Promise<ImageResult<I>>;
/**
 * `quantize` with a palette, for an image without its size, the `width` option, or `colorSpace`.
 *
 * @deprecated 5.0 takes an image with its size (`{ data, format, width, height }` or an `ImageData`), has no `width`
 *     option, and matches in the palette's own space: give the palette its space, `new Palette(bytes, space)`, instead of `colorSpace`.
 */
export function quantize<I extends ImageLike>(image: I, colors: number | PaletteLike, options?: MappingOptions): Promise<ImageResult<I>>;

/**
 * Maps each pixel of `image` to its nearest colour in a palette you supply (an edited swatch, a brand palette, one cut
 * from a clustering). Pixels are matched in the palette's own colour space if it is a `Palette` (one this library made),
 * so an OKLab palette maps the way `clustering.quantize` does; plain bytes carry no space and are matched in RGB. Name a
 * `colorSpace` to override either. Returns the same kind of thing as `quantize`.
 *
 * @deprecated Use `quantize(image, palette, options)`, which takes the same palette and options (since 4.4.0). This name
 *     keeps working through 4.x and is removed in 5.0.
 */
export function quantizeWithPalette<I extends ImageLike>(image: I, palette: PaletteLike, options?: MappingOptions): Promise<ImageResult<I>>;

/**
 * Like `quantize`, but returns each pixel's palette index instead of its colour, with the palette (for palette
 * PNGs, pixel art and pattern generators). The palette is the one `buildPalette` gives, except that with `transparent`
 * pixels below the cutoff are left out of it.
 *
 * @param k The most palette entries in the result (`k` means this in every function), counting the transparent entry
 *     if there is one, so `256` is the most a GIF or palette PNG holds. Fewer come back when the image has fewer distinct colours.
 *     A colour is kept besides the transparent entry whenever the image has visible pixels, so with `transparent`,
 *     `k = 1` can give 2 entries; an image with no visible pixels gives just the transparent entry.
 */
export function quantizeToIndices(image: SizedImage, k: number, options?: CountIndexOptions): Promise<IndexedImage>;
/**
 * Returns each pixel's index into `palette`, which is returned too (since 4.4.0; what `quantizeToIndicesWithPalette` does,
 * and the form 5.0 keeps). With `transparent`, the transparent entry is added after the palette. Nothing is clustered, so
 * `precision` and `alpha` are errors here.
 */
export function quantizeToIndices(image: SizedImage, palette: PaletteLike, options?: PaletteIndexMapOptions): Promise<IndexedImage>;
/** Either form, for a value typed as a count or a palette: only the options both forms take. */
export function quantizeToIndices(image: SizedImage, colors: number | PaletteLike, options?: PaletteIndexMapOptions): Promise<IndexedImage>;
/**
 * `quantizeToIndices` with a count, for an image without its size or with the `width` option.
 *
 * @deprecated 5.0 takes an image with its size (`{ data, format, width, height }` or an `ImageData`) and has no `width` option.
 */
export function quantizeToIndices(image: ImageLike, k: number, options?: QuantizeIndexOptions): Promise<IndexedImage>;
/**
 * `quantizeToIndices` with a palette, for an image without its size, the `width` option, or `colorSpace`.
 *
 * @deprecated 5.0 takes an image with its size (`{ data, format, width, height }` or an `ImageData`), has no `width`
 *     option, and matches in the palette's own space: give the palette its space, `new Palette(bytes, space)`, instead of `colorSpace`.
 */
export function quantizeToIndices(image: ImageLike, colors: number | PaletteLike, options?: MappingIndexOptions): Promise<IndexedImage>;

/**
 * Like `quantizeWithPalette`, but returns indices into `palette`, which is returned too.
 *
 * @deprecated Use `quantizeToIndices(image, palette, options)`, which takes the same palette and options, `transparent`
 *     included (since 4.4.0). This name keeps working through 4.x and is removed in 5.0.
 */
export function quantizeToIndicesWithPalette(image: ImageLike, palette: PaletteLike, options?: MappingIndexOptions): Promise<IndexedImage>;
export {};
