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
 * newer format version, or an older one that lacks what was asked for), `out-of-memory`, `wasm-load-failed` (the
 * WebAssembly module could not be loaded or compiled: a missing or blocked file, a browser without SIMD, or a `.wasm`
 * from another version of the library), and in the worker entry `worker-terminated` and `worker-failed` (the worker
 * could not start, crashed, or runs a script from another version of the package).
 */
export type ErrorCode = 'invalid-argument' | 'invalid-clustering' | 'unsupported-version' | 'out-of-memory' | 'wasm-load-failed'
    | 'worker-terminated' | 'worker-failed';

/**
 * Which argument an error is about, for programs (the message is for people and may change): the image, `k`, the
 * clustering or palette, the options object as a whole, or one option as `options.<name>` (for example
 * `'options.colorSpace'`). `colorSpace` is the second argument of `new Palette(bytes, colorSpace)`.
 */
export type ErrorArgument = 'image' | 'k' | 'clustering' | 'palette' | 'colorSpace' | 'options' | `options.${string}`;

/**
 * An `Error` thrown by this library. There is no class to test with `instanceof`: use `isCodedError`, or check `code`.
 * A minor release may add a code, as it may add a name to the other lists: switch over codes with a default branch. An
 * abort rejects with the signal's reason (an `AbortError` by default), which is not a `CodedError`.
 */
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

/** The fields every raw image has. Internal: name an image through `RawImage`. */
interface RawImageFields {
    /** The pixels, `width * height` of them, laid out as `format` says. */
    data: Uint8Array | Uint8ClampedArray;
    /** Width in pixels: a whole number. Dithering reads it, and `quantize` copies it to its result. */
    width: number;
    /** Height in pixels: a whole number, with `width * height` pixels in `data`. */
    height: number;
}

/**
 * RGBA or BGRA bytes. `premultiplied: true` says the colours are multiplied by alpha (canvas, Electron, WebGL).
 * Internal: name it through `RawImage<'rgba'>` or `RawImage<'bgra'>`.
 */
interface RawImageWithAlpha<F extends 'rgba' | 'bgra' = 'rgba' | 'bgra'> extends RawImageFields {
    format: F;
    /**
     * The colours are multiplied by alpha (what a canvas surface, Electron's `toBitmap()`, WebGL and Cairo hold). They are
     * read as straight colours (divided by alpha), and `quantize` gives the mapped colours back multiplied, copied as
     * given: the result has the same `premultiplied` as the input. For a straight destination (`ImageData`, PNG encoders),
     * use `quantizeToIndices` and write palette colours with the input's alpha; un-premultiplying the output loses colour.
     * The guides' "Straight pixels from a premultiplied source" has the loop.
     */
    premultiplied?: boolean | undefined;
}

/**
 * Formats without alpha. `premultiplied: false` says nothing; `true` doesn't compile, and is rejected at run time.
 * Internal: name it through `RawImage<'rgb'>`, `RawImage<'rgbx'>` or `RawImage<'bgrx'>`.
 */
interface RawImageWithoutAlpha<F extends 'rgb' | 'rgbx' | 'bgrx' = 'rgb' | 'rgbx' | 'bgrx'> extends RawImageFields {
    format: F;
    /** Accepted as `false` and does nothing here; `true` is an `invalid-argument` error, since there is no alpha. */
    premultiplied?: false | undefined;
}

/**
 * An image as raw bytes that say their layout and size, `{ data, format, width, height }`: for RGB or BGRA data, a
 * `Uint8ClampedArray`, or Node, where there is no `ImageData`. `RawImage<'bgra'>` is one format. A bare `Uint8Array`
 * isn't an image: it says neither. Functions that return an image give back an object with the input's own keys
 * (`format`, `width`, `height`, and `premultiplied` when given) and a new `data`.
 */
export type RawImage<F extends ImageFormat = ImageFormat> =
    F extends 'rgba' | 'bgra' ? RawImageWithAlpha<F> : F extends 'rgb' | 'rgbx' | 'bgrx' ? RawImageWithoutAlpha<F> : never;

/**
 * The platform's `ImageData` class where the global exists (the DOM lib, or typings for a canvas polyfill), and `never`
 * where it doesn't, so these declarations compile with or without the DOM lib, in browser and Node-only projects.
 */
export type PlatformImageData = typeof globalThis extends { ImageData: { prototype: infer T } } ? T : never;

/** An image: `ImageData`, or a `RawImage` (`{ data, format, width, height }`). Functions that return an image give back the same kind. */
export type ImageLike = PlatformImageData | RawImage;

/**
 * What a function that returns an image gives back for the input it was given: the same kind of thing. `ImageData` for
 * `ImageData`; for an image object, one with the input's own keys and a new `data: Uint8Array`.
 */
export type ImageResult<I extends ImageLike> =
    I extends RawImage ? Omit<I, 'data'> & { data: Uint8Array }
    : I extends PlatformImageData ? PlatformImageData
    : never;

/** `WebAssembly.Module` where the global exists, else `never` (see `PlatformImageData`). */
export type WasmModule = typeof globalThis extends { WebAssembly: { Module: { prototype: infer M } } } ? M : never;

/** The space colours are clustered and matched in. */
export type ColorSpace = 'rgb' | 'oklab';

/** A palette as `palette.toJSON()` gives it, and as a structured clone of a `Palette` (`postMessage`, IndexedDB) leaves it. */
export interface SavedPalette {
    /** Flat RGB bytes: a `Uint8Array`, or an array of whole numbers from 0 to 255, whole colours (a multiple of 3). */
    bytes: Uint8Array | Uint8ClampedArray | readonly number[];
    /** The space the colours were made in. Absent means `'rgb'`. */
    colorSpace?: ColorSpace | undefined;
}

/**
 * A palette: flat RGB bytes (`[r, g, b, r, g, b, …]`) and the colour space they were made in, which is the space
 * `quantize(image, palette)` and `quantizeToIndices(image, palette)` match pixels in. Every function here that returns
 * a palette returns this.
 *
 * It is a value with fields, not a `Uint8Array`: give `palette.bytes` to an encoder or a file. A structured clone
 * (`postMessage`, IndexedDB) keeps the fields but not the class, so `new Palette(received)` makes it a `Palette` again;
 * `JSON.stringify` writes `{ bytes, colorSpace }`, which the constructor also takes back. `instanceof Palette` is true
 * for a palette from any copy of this library of the same major version. Iterating a palette (`for … of`, spreading,
 * `Array.from`) throws a `TypeError` that names `.bytes`.
 */
export class Palette {
    /**
     * A palette from flat RGB bytes (a `Uint8Array`, `Uint8ClampedArray` or plain array of whole numbers from 0 to 255,
     * copied), whole colours (a multiple of 3; empty is allowed). Nothing is coerced into a byte, so `[300, 0, 0]` or a
     * string is an `invalid-argument` error. `colorSpace` defaults to `'rgb'`.
     */
    constructor(bytes: Uint8Array | Uint8ClampedArray | readonly number[], colorSpace?: ColorSpace);
    /**
     * A palette from another `Palette` (a copy), `toJSON()`'s output, or a structured clone of one: its bytes and colour
     * space. Other keys (`size`) are ignored and worked out again. `colorSpace`, if given, replaces the saved one.
     */
    constructor(saved: SavedPalette | Palette, colorSpace?: ColorSpace);
    /** The colours, as flat RGB bytes: what an encoder takes. A copy, made on each read: changing it changes nothing. */
    readonly bytes: Uint8Array;
    /** The space the colours were made in, and are matched in. `'rgb'` for a palette made from plain bytes. */
    readonly colorSpace: ColorSpace;
    /** The number of colours: `bytes.length / 3`. */
    readonly size: number;
    /** `{ bytes, colorSpace }` with `bytes` as an array of numbers, so `JSON.stringify` works; `new Palette(saved)` takes it back. */
    toJSON(): { bytes: number[]; colorSpace: ColorSpace };
}

/** A clustering as `clustering.toJSON()` gives it: lossless, with the bytes in base64. `new Clustering(saved)` takes it back. */
export interface SavedClustering {
    /** The clustering's format version (as `Clustering.formatVersion`). */
    formatVersion: number;
    colorSpace: ColorSpace;
    /** The largest useful k (as `Clustering.maxColors`). */
    maxColors: number;
    /** The clustering's bytes, in base64. The other fields are worked out from them again, never trusted. */
    bytes: string;
}

/**
 * A clustering: the colour hierarchy of an image, as `buildClustering` returns it. Store its `bytes` (a file, IndexedDB,
 * next to the image) and cut it to a palette of any size, as often as you like: the cuts are synchronous, run in
 * JavaScript on any thread, and need no WebAssembly (a `Clustering` from a worker cuts on the calling thread).
 *
 * It is a value with fields, not a `Uint8Array`. A structured clone keeps the fields but not the class, so
 * `new Clustering(received)` makes it a `Clustering` again; `JSON.stringify` writes a `SavedClustering`, which the
 * constructor also takes back. `instanceof Clustering` is true for a clustering from any copy of this library of the
 * same major version. A clustering is not a palette: passing one where a palette goes is an error.
 */
export class Clustering {
    /**
     * A clustering from its stored bytes (a `Uint8Array`, copied), a structured clone of a `Clustering` (`{ bytes }`), or
     * `toJSON()`'s output. It checks the bytes (format version 2 or 3, lengths, checksum) and throws
     * `invalid-clustering` unless they are a clustering, or `unsupported-version` for a newer format. The records are
     * checked as each cut replays them, so a cut of a damaged clustering throws `invalid-clustering`.
     */
    constructor(source: Uint8Array | { bytes: Uint8Array } | SavedClustering);
    /** The clustering's bytes: what you store. A copy, made on each read: changing it changes nothing. */
    readonly bytes: Uint8Array;
    /** The format of the bytes: 3 for a clustering from 3.x and later, 2 for one from 2.x, which cuts palettes only. */
    readonly formatVersion: number;
    /** The space it was clustered in, and the space its palettes carry. */
    readonly colorSpace: ColorSpace;
    /** The number of colours clustered (distinct colours, or groups below `precision: 8`): the largest useful k. */
    readonly maxColors: number;
    /**
     * The palette of at most `k` colours: all `maxColors` when `k` is larger, and `invalid-argument` when it isn't a whole
     * number of at least 1. Colours come in split order: the palette for k + 1 is the one for k with one colour split
     * in two, so entries keep their place as k grows (not sorted by share). Synchronous: microseconds at k = 16, tens of
     * milliseconds at k = maxColors on a clustering of a million colours.
     */
    getPalette(k: number): Palette;
    /** The k-colour palette with each colour's weight and share, for swatches with percentages. Needs format version 3. */
    getSwatches(k: number): Swatches;
    /** The error curve and totals of this clustering. Needs format version 3. */
    getClusteringInfo(): ClusteringInfo;
    /**
     * A `SavedClustering`, lossless, so `JSON.stringify` works (loggers, devtools, framework state) and the constructor
     * takes it back. About a third larger than `bytes`: store `bytes` where you can.
     */
    toJSON(): SavedClustering;
}

/**
 * A palette to map with or choose from: a `Palette` (matched in its own colour space), or flat RGB bytes as a
 * `Uint8Array`, `Uint8ClampedArray` or plain array of whole numbers from 0 to 255 (matched in RGB). A `Clustering` is
 * not one; neither is a structured clone of a `Palette` (rebuild it with `new Palette(saved)`).
 */
export type PaletteLike = Palette | Uint8Array | Uint8ClampedArray | readonly number[];

/**
 * A palette with how much of the image each of its colours covers, for swatches with percentages. The three come from one
 * cut of one clustering, so they line up by construction: entry `i` of each describes the same colour. For hex strings and
 * the largest share first, copy the function in the guides:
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

/** What a clustering holds (`clustering.getClusteringInfo()`). */
export interface ClusteringInfo {
    /**
     * The format of the clustering's bytes: the data version (compare it with the exported `formatVersion`, the one this
     * build writes), not the library's `version`.
     */
    formatVersion: number;
    colorSpace: ColorSpace;
    /** Bits per channel it was clustered with. */
    precision: number;
    /**
     * The alpha cutoff (1-255) the clustering was made with (`transparent` in `ClusteringOptions`), or `false` for none.
     * Pass it to `quantizeToIndices(image, clustering.getPalette(k), { transparent })` so clustering and mapping agree.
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

/** How pixel opacity affects clustering. */
export type AlphaMode = 'weight' | 'ignore';

/** Cancelling a long call and watching its progress, for every function that takes an image. Both are optional and can be used apart. */
export interface ProgressOptions {
    /**
     * Cancels the call. A call given a `signal` clusters and maps in slices of about 10 ms and checks the signal
     * between them, so an abort takes effect within a slice, not after the whole call. It rejects with the signal's
     * `reason` (an `AbortError` by default), like `fetch`; note that it is that reason that is thrown, so it has the
     * signal's own `name`, not an `ErrorCode`. A signal that is already aborted does no work. The call's result is the
     * same as without a signal. In the worker entry the worker stops working on the call too, and a call still waiting
     * its turn never starts.
     */
    signal?: AbortSignal | undefined;
    /**
     * Called with the fraction done, from 0 to 1, as the call runs: between slices (about every 10 ms; a small image
     * may report only 0 and 1), never going backwards, ending with 1. It is approximate and not linear in time. Giving
     * it also makes the call run in slices, so other tasks (such as painting) get a turn while it works.
     */
    onProgress?: ((progress: number) => void) | undefined;
}

/** Options for building the colour hierarchy: `buildClustering`, `buildPalette`, and `quantize` and `quantizeToIndices` with a count. */
export interface ClusteringOptions extends ProgressOptions {
    /**
     * `'rgb'` (default) minimises squared sRGB error, which is what MSE/PSNR measure.
     * `'oklab'` clusters in OKLab. Neither is better everywhere: see "Choosing a colour space" in docs/api.md. The
     * palettes made carry it, and are matched in it. A clustering option only: a palette says where it matches.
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
     * whole instead of by opacity. That is the model of indexed output (GIF, palette PNG), and it gives the same palette
     * everywhere: `buildPalette(image, k, { transparent })` is the palette `quantizeToIndices(image, k + 1, { transparent })`
     * uses before its transparent entry. The cutoff is recorded in the clustering (see `ClusteringInfo.transparent`).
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

/**
 * Options for mapping pixels to a palette: `quantize(image, palette)`, `quantizeToIndices(image, palette)`, and the
 * mapping half of both with a count. With `signal` or `onProgress`, mapping runs in slices, as clustering does. There
 * is no `colorSpace` (a palette matches in its own space; with a count, in the space it clusters in) and no `width`
 * (dithering reads the image's own).
 */
export interface MappingOptions extends ProgressOptions {
    /**
     * Dithering: `false` (default); `true` or a strength from 0 to 1 for Floyd-Steinberg error diffusion; a method name
     * (`'floyd-steinberg'`, `'atkinson'`, `'ordered'`); or a {@link DitherOptions} object, which the other forms are
     * shorthands for. A strength of 0 is no dithering. See "Choosing a dither method" in docs/api.md.
     */
    dither?: boolean | number | DitherMethod | DitherOptions | undefined;
}

/** Options that only `quantizeToIndices` takes. */
export interface IndexOptions {
    /**
     * `false` (default): every pixel gets the index of its nearest colour, whatever its alpha.
     * `true`, or an alpha cutoff from 1 to 255 (`true` means 128): if the image has alpha (RGBA or BGRA) and has pixels with alpha
     * below the cutoff, they get an extra entry after the palette (black, taking no part in matching), as GIFs and palette
     * PNGs expect; its index is the result's `transparentIndex`. Every other pixel is shown fully opaque in its nearest
     * colour. With a count, `k` counts that entry, so `k = 256` gives at most 256 entries (255 colours and the
     * transparent one) and 8-bit indices, the limit of a GIF or palette PNG; at least one colour is kept when any pixel
     * is visible (an image with none gives just the transparent entry), and the pixels below the cutoff are also left
     * out of clustering (see `ClusteringOptions.transparent`). With a palette you supply there is no `k`: the entry is
     * added after your palette as it is.
     */
    transparent?: boolean | number | undefined;
}

/** The clustering options, which a call with a palette doesn't take (nothing is clustered): `never`, so a variable holding one doesn't compile either. Internal. */
interface NoClusteringOptions {
    colorSpace?: never;
    precision?: never;
    alpha?: never;
}

/** Clustering and mapping options together, for `quantize` with a count, which does both. */
export type QuantizeOptions = ClusteringOptions & MappingOptions;
/** The options of `quantizeToIndices` with a count: clustering, mapping and indexed-output options. */
export type QuantizeIndexOptions = QuantizeOptions & IndexOptions;
/** The options of `quantize` with a palette: mapping options only. */
export type PaletteOptions = MappingOptions & NoClusteringOptions & { transparent?: never };
/** The options of `quantizeToIndices` with a palette: mapping and indexed-output options. */
export type PaletteIndexOptions = MappingOptions & NoClusteringOptions & IndexOptions;

interface IndexedImageFields {
    /**
     * Every colour an encoder writes, as flat RGB bytes, one entry per index, the transparent entry included (last), since
     * a GIF or palette PNG holds that entry in its palette. With a palette you gave, its colours come first, in your
     * order, unchanged and not deduplicated, so index i is your colour i. Empty for an image with no pixels; an image
     * with pixels but no visible colour has a single black entry, or with `transparent`, just the transparent entry.
     * Not for mapping again: the transparent entry would become an ordinary black colour. Use `palette` for that.
     */
    entries: Uint8Array;
    /**
     * The colours without the transparent entry, in the space they were matched in: map another image to the same
     * colours with `quantizeToIndices(next, result.palette, { transparent })`.
     */
    palette: Palette;
    /** The index of the entry for fully transparent pixels in `entries`, or `null` if there is none. */
    transparentIndex: number | null;
    /** Copied from the image. */
    width: number;
    /** Copied from the image. */
    height: number;
}

/**
 * One index per pixel in `indices`: a `Uint8Array` up to 256 entries, a `Uint16Array` up to 65536, else a
 * `Uint32Array`. `indexBits` says which (8, 16 or 32), and checking it narrows `indices` to that array type. The entries
 * are straight even for a premultiplied input: indexed output has no partial alpha, so there is nothing to premultiply.
 */
export type IndexedImage =
    | (IndexedImageFields & { indexBits: 8; indices: Uint8Array })
    | (IndexedImageFields & { indexBits: 16; indices: Uint16Array })
    | (IndexedImageFields & { indexBits: 32; indices: Uint32Array });

/** Options of `chooseFrom`. */
export interface ChooseOptions {
    /** The space the search measures distance in: `'rgb'` (default) or `'oklab'`. It doesn't follow the clustering's or the palette's space. */
    colorSpace?: ColorSpace | undefined;
    signal?: AbortSignal | undefined;
}

/** What `chooseFrom` returns. */
export interface PaletteChoice {
    /** Exactly k positions in the palette given, ascending: no ranking (count the mapped pixels for a legend). */
    indices: number[];
    /** The chosen colours, in the order of `indices`, in the given palette's space: map with it, and index s of the result is entry indices[s]. */
    palette: Palette;
}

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

/** The version of this library, as in its `package.json` (for example `'5.0.0'`). The WebAssembly module checks it matches its own when it loads. */
export const version: string;

/**
 * The version of the data this library stores: the format of the clusterings `buildClustering` writes (a clustering's own
 * is its `formatVersion`). One integer for the library's stored data, unrelated to `version`: it changes only when the
 * stored format does, so a new release that keeps the format keeps this number, and a minor release may raise it.
 * Every earlier format from 2 on stays readable (format 2 cuts palettes only).
 */
export const formatVersion: number;

/**
 * Loads the WebAssembly module. Every other function does it on first use, so calling `init` is optional, except to
 * say where the module is (`wasm`), which must come before any other call. The first load that succeeds wins; a
 * failed one can be retried.
 */
export function init(options?: InitOptions): Promise<void>;

/**
 * Builds the colour hierarchy for an image: the expensive step, done once. Cut the result to a palette of any size with
 * `clustering.getPalette(k)`, and store its `bytes`. An image with no visible pixels gives a clustering that cuts to an
 * empty palette.
 */
export function buildClustering(image: ImageLike, options?: ClusteringOptions): Promise<Clustering>;

/**
 * A palette of at most `k` colours for `image` (fewer if it has fewer distinct colours), in split order (see
 * `clustering.getPalette(k)`): `buildClustering` then `getPalette(k)`, in one call. It clusters the image each time: to
 * try several sizes, call `buildClustering` once and cut it.
 *
 * @param k The most colours in the result: a whole number, at least 1.
 */
export function buildPalette(image: ImageLike, k: number, options?: ClusteringOptions): Promise<Palette>;

/**
 * Reduces `image` to at most `k` colours, clustering it first, and returns the mapped image as the same kind of thing
 * you gave: `ImageData` for `ImageData`, an object with the same keys for a `RawImage` (`ImageResult`; a value typed as
 * the union `ImageLike` gives the union). Each pixel keeps its own alpha.
 *
 * @param k The most colours in the result: a whole number, at least 1.
 */
export function quantize<I extends ImageLike>(image: I, k: number, options?: QuantizeOptions): Promise<ImageResult<I>>;
/**
 * Maps each pixel of `image` to its nearest colour in `palette`, used as given, and matched in its own space (a
 * `Palette`'s `colorSpace`, RGB for plain bytes). Nothing is clustered, so `colorSpace`, `precision`, `alpha` and
 * `transparent` are errors here.
 */
export function quantize<I extends ImageLike>(image: I, palette: PaletteLike, options?: PaletteOptions): Promise<ImageResult<I>>;
/** Either form, for a value typed as a count or a palette: only the options both forms take. */
export function quantize<I extends ImageLike>(image: I, colors: number | PaletteLike, options?: PaletteOptions): Promise<ImageResult<I>>;

/**
 * Like `quantize`, but returns each pixel's index instead of its colour, with the entries an encoder writes (for
 * palette PNGs, GIFs, pixel art and pattern generators). The palette is the one `buildPalette` gives, except that with
 * `transparent` pixels below the cutoff are left out of it.
 *
 * @param k The most entries in the result, counting the transparent entry if there is one, so `256` is the most a GIF
 *     or palette PNG holds. A colour is kept besides the transparent entry whenever the image has visible pixels, so
 *     with `transparent`, `k = 1` can give 2 entries; an image with no visible pixels gives just the transparent entry.
 */
export function quantizeToIndices(image: ImageLike, k: number, options?: QuantizeIndexOptions): Promise<IndexedImage>;
/**
 * Returns each pixel's index into `palette`, used as given (its colours are the first entries, in your order), and
 * matched in its own space. With `transparent`, the transparent entry is added after it. Nothing is clustered, so
 * `colorSpace`, `precision` and `alpha` are errors here.
 */
export function quantizeToIndices(image: ImageLike, palette: PaletteLike, options?: PaletteIndexOptions): Promise<IndexedImage>;
/** Either form, for a value typed as a count or a palette: only the options both forms take. */
export function quantizeToIndices(image: ImageLike, colors: number | PaletteLike, options?: PaletteIndexOptions): Promise<IndexedImage>;

/**
 * Chooses the k entries of a fixed palette (threads, bricks, inks) that best represent the clustered image: their
 * positions and colours. Needs a clustering of format version 3.
 *
 * @param k How many entries to choose: a whole number from 1 to the palette's size.
 */
export function chooseFrom(clustering: Clustering, palette: PaletteLike, k: number, options?: ChooseOptions): Promise<PaletteChoice>;

/**
 * The engine calls as one type, for code that takes either entry: the main entry's module and a worker from
 * `createWorker()` both satisfy it.
 */
export interface Engine {
    init(options?: InitOptions): Promise<void>;
    buildClustering: typeof buildClustering;
    buildPalette: typeof buildPalette;
    quantize: typeof quantize;
    quantizeToIndices: typeof quantizeToIndices;
    chooseFrom: typeof chooseFrom;
}
