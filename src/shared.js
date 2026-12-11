// Shared by both entries (index.js and worker.js) and the worker thread: errors, option snapshots, reading a clustering's
// header, the Palette and Clustering types, and the markers that carry those types across the worker boundary. Imported as
// './shared.js'; the build rewrites that to './shared.mjs' or './shared.cjs' (scripts/babel-import-extensions.cjs).

// The library's version: package.json is the source, and scripts/sync-version.mjs keeps this line (and the copy the .wasm
// is built from, src/version.hpp) in step with it. Do not edit it by hand.
export const version = '5.0.0-beta.1';

export const colorSpaceCodes = {'rgb': 0, 'oklab': 1};
// Every option whose value is one of a fixed set of names has the set exported as a frozen list (like errorCodes,
// ditherMethods and ditherSteps), for building a choice from it or checking a value against it.
export const colorSpaces = Object.freeze(Object.keys(colorSpaceCodes));
export const imageFormats = Object.freeze(['rgb', 'rgba', 'bgra', 'rgbx', 'bgrx']);
// Bytes per pixel of an image format: 3 for 'rgb', 4 for the rest.
export const channels = (format) => format === 'rgb' ? 3 : 4;
// Whether an image format's fourth byte is alpha ('rgbx' and 'bgrx' have a padding byte there instead).
export const hasAlpha = (format) => format === 'rgba' || format === 'bgra';
// The accepted formats as text, for messages: 'rgb', 'rgba', 'bgra', 'rgbx' or 'bgrx'.
export const formatNames = imageFormats.map((f) => `'${f}'`).join(', ').replace(/, ([^,]*)$/, ' or $1');

// The error for an image whose pixels were transferred away (detached): `what` is 'bare' (a typed array passed as the
// image), 'imagedata' or 'data' (a { data, format } object). Both entries report it in these words.
export const detachedError = (what) => fail('invalid-argument', what === 'imagedata'
    ? "Invalid image: the ImageData's pixels were transferred away (detached), for example to a worker created with transfer: true."
    : `Invalid image${what === 'data' ? ' data' : ''}: its buffer was transferred away (detached), for example to a worker created with transfer: true, so it has no pixels left. Pass a copy if you need to keep using it.`, 'image');
export const alphaModes = Object.freeze(['weight', 'ignore']);
export const colorSpaceName = (code) => code === 1 ? 'oklab' : 'rgb';

// Every error this library throws is an Error with a `code` saying what went wrong, so callers needn't match on message
// text: 'invalid-argument' (image, k, options, palette), 'invalid-clustering', 'unsupported-version' (a clustering from a
// newer format, or an older one without what was asked for), 'out-of-memory', 'wasm-load-failed', and in the worker entry
// 'worker-terminated' and 'worker-failed'. When the error is about one argument, `argument` names it for programs (the
// message is for people): 'image', 'k', 'clustering', 'palette', 'colorSpace', 'options', or 'options.<key>' for one option.
// Every code `fail` gives, for programs that branch on them or forward them (a wrapper package, an IPC bridge).
export const errorCodes = Object.freeze(['invalid-argument', 'invalid-clustering', 'unsupported-version', 'out-of-memory', 'wasm-load-failed', 'worker-terminated', 'worker-failed']);

// Whether `value` is one of this library's errors: an error (or, after crossing Electron's IPC or a postMessage, a plain
// object) with a string message and one of `errorCodes`. Checking `code` alone isn't enough: Node's own errors have a
// `code` too ('ENOENT'), and an abort rejects with the signal's reason, which has none.
export const isCodedError = (value) => value !== null && typeof value === 'object'
    && typeof value.message === 'string' && typeof value.code === 'string' && errorCodes.includes(value.code);

export const fail = (code, message, argument) => Object.assign(new Error(message), argument === undefined ? {code} : {code, argument});

// The module's memory is at most 2 GB (MAXIMUM_MEMORY in build:wasm) and its allocator takes a 32-bit signed size, so a
// buffer of 2 GB or more can never be copied in: _malloc would read its length as negative, or (from 4 GB) wrap it to a
// small number and hand back a block too short for the copy. Such buffers are rejected before any allocation, and the
// worker entry rejects them before sending, as the main entry does (from 4 GB a buffer can't even be cloned to send).
export const maxBytes = 2 ** 31;
export const sizeText = (bytes) => bytes >= 2 ** 30 ? `${(bytes / 2 ** 30).toFixed(2)} GB` : `${Math.round(bytes / 2 ** 20)} MB`;
export const tooLarge = (bytes) => fail('out-of-memory', `The input is ${sizeText(bytes)}, more than the WebAssembly module can hold: it has at most 2 GB in all, for the pixels and the work on them, so an image's pixel data must stay under about 1.9 GB (about 480 megapixels at 4 bytes per pixel). Scale the image down for its palette (averaged down to about 4 megapixels or more, it gives nearly the same palette), and map a full-size image in strips of whole rows with \`quantize(image, palette)\`.`);

// Type checks by tag rather than `instanceof`, so values from another realm (an iframe, a vm context, a test sandbox,
// whose Uint8Array is a different constructor) are recognised. A Node Buffer is a Uint8Array by tag too.
const tag = (value) => Object.prototype.toString.call(value);
export const isUint8Array = (value) => ArrayBuffer.isView(value) && tag(value) === '[object Uint8Array]';
export const isUint8ClampedArray = (value) => ArrayBuffer.isView(value) && tag(value) === '[object Uint8ClampedArray]';
export const isArrayBufferLike = (value) => tag(value) === '[object ArrayBuffer]' || tag(value) === '[object SharedArrayBuffer]';

// A typed array whose buffer was transferred away (to a worker, say) is empty and can't be read or viewed.
export const isDetached = (view) => {
    const buffer = view.buffer;
    if (typeof buffer.detached === 'boolean') {return buffer.detached;}
    try {new Uint8Array(buffer, 0, 0); return false;} catch (error) {return true;}
};

// An ImageData: checked by tag as well as `instanceof`, so one from another realm (an iframe's canvas) is recognised, and by
// its class's name with the shape of one, for implementations that have neither the tag nor the global (node-canvas under
// jsdom, skia-canvas, whose tag is plain [object Object]).
export const isImageData = (value) => typeof value === 'object' && value !== null
    && ((typeof ImageData !== 'undefined' && value instanceof ImageData) || tag(value) === '[object ImageData]'
        || (typeof value.constructor === 'function' && value.constructor.name === 'ImageData'
            && isUint8ClampedArray(value.data) && Number.isInteger(value.width) && Number.isInteger(value.height)));

// ImageData can hold other pixel formats than 8-bit RGBA (Chromium's pixelFormat: 'rgba-float16', with a Float16Array of
// pixels). The library reads 8-bit RGBA only, so those are rejected, rather than read as the bytes of their floats.
export const checkImageDataPixels = (image) => {
    if (isUint8ClampedArray(image.data)) {
        // skia-canvas's ImageData can hold other layouts in the same clamped array ({ colorType: 'bgra' }, 'rgb888x',
        // 'gray8', ...), and node-canvas's other pixel formats ('A8', 'RGB16_565') give fewer bytes: read as RGBA, they give
        // swapped colours or the wrong pixel count, so they are rejected, with the { data, format } to pass where one fits.
        // skia-canvas stores short and canonical spellings ('rgba' or 'RGBA8888', 'bgra' or 'BGRA8888', 'rgb' or 'RGB888x').
        const colorType = image.colorType;
        const kind = typeof colorType === 'string' ? colorType.toLowerCase() : colorType;
        if (kind !== undefined && kind !== 'rgba' && kind !== 'rgba8888') {
            const format = kind === 'bgra' || kind === 'bgra8888' ? 'bgra' : kind === 'rgb' || kind === 'rgb888x' ? 'rgbx' : null;
            const instead = format ? ` Pass { data: imageData.data, format: '${format}', width, height } instead.` : " Ask for colorType 'rgba'.";
            throw fail('invalid-argument', `Invalid image: this ImageData holds ${describe(colorType)} pixels, and an ImageData is read as 8-bit RGBA.${instead}`, 'image');
        }
        const needed = image.width * image.height * 4;
        if (image.data.length !== needed) {
            throw fail('invalid-argument', `Invalid image: this ImageData's data has ${counted(image.data.length, 'byte', 'bytes')}, but ${image.width} x ${image.height} RGBA pixels need ${needed}.`, 'image');
        }
        return;
    }
    const format = typeof image.pixelFormat === 'string' ? ` (pixelFormat: '${image.pixelFormat}')` : '';
    throw fail('invalid-argument', `Invalid image: this ImageData doesn't hold 8-bit RGBA pixels${format}, and the library reads only those. Ask for 8-bit pixels with getImageData(x, y, width, height, { pixelFormat: 'rgba-unorm8' }), or draw it to a canvas with the default format and take getImageData() from that.`, 'image');
};

// An ImageData like `like`, with these pixels: made with `like`'s own class where it has one, so an ImageData from another
// implementation (node-canvas, in Node or under jsdom) comes back as one that implementation accepts, and where there is
// no global ImageData at all. The colour space is kept ('display-p3' canvases), since the pixels are still in it.
export const imageDataLike = (like, pixels) => {
    const {width, height, colorSpace} = like;
    const own = like.constructor;
    const make = typeof own === 'function' && own.name === 'ImageData' ? own : typeof ImageData === 'function' ? ImageData : null;
    if (!make) {throw fail('invalid-argument', "Invalid image: an ImageData whose class can't be used to make the result. Pass { data, format: 'rgba', width, height } instead.", 'image');}
    return colorSpace ? new make(pixels, width, height, {colorSpace}) : new make(pixels, width, height);
};

// What to say about something that isn't an image, when it is a common thing to pass by mistake: each has a one-line fix.
export const imageHint = (image) => {
    const decode = " Decode it to pixels first, then pass them.";
    if (image === undefined || image === null) {return ` Got ${image}.`;}
    if (typeof image === 'string') {return ` Got a string (a file name, URL or data URL?): load and decode it to pixels first.`;}
    if (typeof image !== 'object') {return ` Got a ${typeof image}.`;}
    if (Array.isArray(image)) {return " Got a plain array: pass { data: new Uint8Array(array), format: 'rgba', width, height } (or format: 'rgb' for 3 bytes a pixel).";}
    if (isArrayBufferLike(image)) {return " Got an ArrayBuffer, which has no pixel layout: pass { data: new Uint8Array(buffer), format: 'rgba', width, height } (if it holds an encoded image file, decode it first).";}
    if (isPalette(image)) {return " Got a Palette: an image goes first, and the palette after it, quantize(image, palette).";}
    if (isClustering(image)) {return " Got a Clustering, which holds no pixels: cut a palette from it with clustering.getPalette(k), then quantize(image, palette).";}
    if (typeof image.getContext === 'function') {return " Got a canvas: pass its pixels, canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height).";}
    if (typeof image.arrayBuffer === 'function' && typeof image.type === 'string') {return " Got a Blob or File, which is an encoded image:" + decode + " (createImageBitmap(blob), draw it to a canvas, then getImageData()).";}
    if (typeof image.copyTo === 'function' && typeof image.codedWidth === 'number') {return " Got a VideoFrame: copy its pixels with frame.copyTo(buffer, { format: 'BGRA' }) and pass { data: buffer, format: 'bgra', width: frame.visibleRect.width, height: frame.visibleRect.height } (or 'BGRX' and 'bgrx' for frames without alpha).";}
    if (typeof image.close === 'function' || typeof image.nodeName === 'string') {return " Got an image element or ImageBitmap: draw it to a canvas (or OffscreenCanvas) and pass getImageData().";}
    if (image.data && !image.format) {return ` It has \`data\` but no \`format\`: add format: 'rgba' (or another of ${formatNames}) to use it as a RawImage.`;}
    return '';
};

// An image object has only these keys; any other own enumerable key (a decoder's result spread in) is an error, with a hint where
// the mistake is a common one. Inherited keys are not checked.
const imageKeys = ['data', 'format', 'width', 'height', 'premultiplied'];
const withinOne = (a, b) => {
    if (a === b) {return true;}
    if (Math.abs(a.length - b.length) > 1) {return false;}
    let i = 0;
    while (i < a.length && i < b.length && a[i] === b[i]) {i++;}
    if (a.length === b.length) {
        // One substitution, or two neighbouring letters swapped (widht).
        return a.slice(i + 1) === b.slice(i + 1) || (a[i] === b[i + 1] && a[i + 1] === b[i] && a.slice(i + 2) === b.slice(i + 2));
    }
    const [long, short] = a.length > b.length ? [a, b] : [b, a];
    return long.slice(i + 1) === short.slice(i);
};
export const checkImageKeys = (image) => {
    for (const key of Object.keys(image)) {
        if (imageKeys.includes(key)) {continue;}
        let hint = '';
        if (key === 'premultiply') {hint = ' Did you mean premultiplied: true?';}
        else if (key === 'channels' || key === 'size' || key === 'depth') {hint = " Take only width and height from a decoder's result.";}
        else {
            const near = imageKeys.find((known) => key.toLowerCase() === known || withinOne(key, known));
            if (near) {hint = ` Did you mean '${near}'?`;}
        }
        throw fail('invalid-argument', `Invalid image: unknown key '${key}'. An image object has data, format, width, height and premultiplied: build it from those rather than spreading a decoder's result.${hint}`, 'image');
    }
};

// A hint for a format name that isn't one: the right case, the name other libraries use for the same bytes, or the nearest
// supported layout.
export const formatHint = (format) => {
    if (typeof format !== 'string') {return '';}
    const lower = format.toLowerCase();
    if (lower !== format && imageFormats.includes(lower)) {return ` Format names are lower case: '${lower}'.`;}
    if (lower === 'xrgb' || lower === 'rgb24') {return " Cairo RGB24 (xRGB) is BGRX in memory on little-endian machines: pass 'bgrx'.";}
    if (lower === 'argb' || lower === 'argb32') {return " Cairo and node-canvas ARGB32 is BGRA in memory on little-endian machines, and premultiplied: pass it as 'bgra' with premultiplied: true (see Input in the API docs).";}
    if (lower === 'bgr' || lower === 'bgr24') {return " 24-bit BGR isn't supported: widen each pixel to 4 bytes and pass 'bgrx'.";}
    return '';
};
// width and height are copied to results and used for dithering, so each must make sense on its own: a whole number of
// pixels that divides the pixel count (and together they account for exactly the pixels in the data).
export const checkSize = (pixels, size, name, argument) => {
    if (size === undefined) {return;}
    if (!Number.isInteger(size) || size < 0) {
        throw fail('invalid-argument', `Invalid ${name}: must be a whole number of pixels.`, argument);
    }
    if (pixels > 0 && (size === 0 || pixels % size !== 0)) {
        throw fail('invalid-argument', `Invalid ${name}: ${size} does not divide the image's ${pixels} pixels into whole rows.`, argument);
    }
};

// `premultiplied` on an image object: true only for 'rgba' and 'bgra' (the formats with alpha); false is accepted on any format.
const checkPremultiplied = (image) => {
    const value = image.premultiplied;
    if (value === undefined || value === false) {return false;}
    if (value !== true) {
        throw fail('invalid-argument', `Invalid image: premultiplied must be true or false, got ${describe(value)}.`, 'image');
    }
    if (image.format !== 'rgba' && image.format !== 'bgra') {
        throw fail('invalid-argument', `Invalid image: premultiplied is for 'rgba' and 'bgra'; '${image.format}' has no alpha, so remove it.`, 'image');
    }
    return true;
};

// Everything checked about an image object whose data is a Uint8Array or Uint8ClampedArray, in this order: format, data length,
// width and height (unknown keys first when either is missing), unknown keys, premultiplied. The main entry and the worker entry (before it posts) both run it, so their errors
// are identical. Returns the premultiplied flag.
export const checkImageObject = (image) => {
    if (!imageFormats.includes(image.format)) {
        throw fail('invalid-argument', `Invalid format: got ${describe(image.format)}; it must be ${formatNames}.${formatHint(image.format)}`, 'image');
    }
    const stride = channels(image.format);
    if (image.data.length % stride !== 0) {
        throw fail('invalid-argument', `Invalid image data: length must be a multiple of ${stride} for '${image.format}'.`, 'image');
    }
    const pixels = image.data.length / stride;
    if (image.width === undefined || image.height === undefined) {
        // A misspelt size ({ widht }) is the likeliest reason it is missing, so the unknown key's hint comes first.
        checkImageKeys(image);
        const missing = image.width === undefined && image.height === undefined ? 'width and height' : image.width === undefined ? 'width' : 'height';
        throw fail('invalid-argument', `Invalid image: it has no ${missing}. An image object says its size: { data, format, width, height }.`, 'image');
    }
    checkSize(pixels, image.width, 'image width', 'image');
    checkSize(pixels, image.height, 'image height', 'image');
    if (image.width * image.height !== pixels) {
        throw fail('invalid-argument', `Invalid image: width x height (${image.width} x ${image.height}) does not match its ${pixels} pixels.`, 'image');
    }
    checkImageKeys(image);
    return checkPremultiplied(image);
};

// The image object's own fields, read once: `data`, `format`, `width`, `height` and `premultiplied` are taken from it here, and
// everything after (validation and use) reads the copy, so a getter that answers differently on a later read changes nothing.
// The copy also names the object's other own enumerable keys (with no value, never read), in order, for the unknown-key check.
// Anything that isn't an object with `data` and `format` is returned as it is (a bare array, ImageData, a function...), or, for
// an object without them, rejected here with the shape error the main entry gives.
export const imageCopy = (image) => {
    if (typeof image !== 'object' || image === null || ArrayBuffer.isView(image) || isImageData(image)) {return image;}
    const data = image.data;
    const format = image.format;
    if (!data || !format) {
        throw fail('invalid-argument', `Invalid image: expected object with \`data\`, \`format\`, \`width\` and \`height\`.${imageHint(image)}`, 'image');
    }
    const copy = Object.create(null);
    copy.data = data;
    copy.format = format;
    copy.width = image.width;
    copy.height = image.height;
    copy.premultiplied = image.premultiplied;
    for (const key of Object.keys(image)) {
        if (!imageKeys.includes(key)) {copy[key] = undefined;}
    }
    return copy;
};

// What the main entry's `load` checks about an image object, from the copy imageCopy made, in its order: data's type, whether its
// buffer is detached, then checkImageObject. The worker entry runs the same before it posts an image. Returns the premultiplied flag.
// What to do with 16-bit pixels (a decoder's Uint16Array for a 16-bit PNG): the library reads 8 bits per channel.
const sixteenBit = (data) => Object.prototype.toString.call(data) === '[object Uint16Array]'
    ? ' 16-bit pixels (a Uint16Array, as decoders give for a 16-bit PNG) have to be shifted down to 8 bits first: Uint8Array.from(data, (v) => v >> 8).' : '';

export const checkImageBody = (image) => {
    if (!isUint8Array(image.data) && !isUint8ClampedArray(image.data)) {
        throw fail('invalid-argument', `Invalid image data: must be Uint8Array or Uint8ClampedArray.${sixteenBit(image.data)}`, 'image');
    }
    if (isDetached(image.data)) {
        throw detachedError('data');
    }
    return checkImageObject(image);
};

// An options object is an ordinary object. A Map, Date, ArrayBuffer or typed array has no own keys and would pass as
// `{}`, silently ignoring what the caller meant. Checked by tag rather than prototype so objects from another realm
// (an iframe, a test sandbox) are fine.
export const isOptionsObject = (value) => value !== null && typeof value === 'object' && Object.prototype.toString.call(value) === '[object Object]';

// One plain copy of an options object, taken once: every enumerable property, own or inherited (so options layered with
// Object.create(defaults) work and an inherited typo is still caught), each read a single time. Everything after this
// uses the copy, so what is validated is what is used, even if a property is a getter that answers differently each time.
// The copy has no prototype, so a key like '__proto__' is just a name.
export const snapshot = (options) => {
    const copy = Object.create(null);
    for (const key in options) {copy[key] = options[key];}
    return copy;
};

// ----- Dithering ------------------------------------------------------------------------------------------------------
// The dither methods and their codes in C, and the step counts ordered dithering takes (the counts that divide the 64
// cells of its 8x8 matrix evenly). Steps 0 tells C to choose: 64 for a palette of two colours, else 16.
const ditherMethodCodes = {'floyd-steinberg': 0, 'atkinson': 1, 'ordered': 2};
// The method names and step counts, exported (like errorCodes) for code that builds options from a form.
export const ditherMethods = Object.freeze(Object.keys(ditherMethodCodes));
export const ditherSteps = Object.freeze([2, 4, 8, 16, 32, 64]);

// A count with its noun in the right number, for messages: 1 byte, 2 bytes.
export const counted = (n, one, many) => `${n} ${n === 1 ? one : many}`;

// A short description of a value for an error message.
export const describe = (value) => typeof value === 'string' ? `'${value}'`
    : typeof value === 'number' || typeof value === 'boolean' || value === null ? String(value)
    : Array.isArray(value) ? 'an array' : typeof value === 'object' ? `a ${Object.prototype.toString.call(value).slice(8, -1)}` : `a ${typeof value}`;

// Reads every form of the dither option: false/undefined (off), true or a strength from 0 to 1 (Floyd-Steinberg, as in
// 3.0), a method name, or an object { method, strength, steps } that the plain forms are shorthands for.
// Returns {strength, method, steps}, with strength 0 meaning no dithering and steps 0 meaning the default.
export const parseDither = (value) => {
    const invalid = (key, message) => fail('invalid-argument', message, key === undefined ? 'options.dither' : `options.dither.${key}`);
    // What a value from a form most likely meant: 'none' for no dithering, or a number given as a string.
    const numeric = (v) => typeof v === 'string' && v.trim() !== '' && Number.isFinite(Number(v));
    const asNumber = (v) => numeric(v) ? ` It is a string: pass a number, for example Number(value).` : '';
    const wrongForm = () => invalid(undefined, `Invalid dither: got ${describe(value)}; it must be a boolean, a strength from 0 to 1, 'floyd-steinberg', 'atkinson', 'ordered', or an object { method, strength, steps }.${
        typeof value === 'string' && ['none', 'off', 'false'].includes(value.trim().toLowerCase()) ? ' Use false for no dithering.' : asNumber(value)}`);
    const has = (key) => Object.prototype.hasOwnProperty.call(ditherMethodCodes, key);
    if (value === undefined || value === false) {return {strength: 0, method: 0, steps: 0};}
    if (value === true) {return {strength: 1, method: 0, steps: 0};}
    if (typeof value === 'number') {
        if (!Number.isFinite(value) || value < 0 || value > 1) {throw wrongForm();}
        return {strength: value, method: 0, steps: 0};
    }
    if (typeof value === 'string' && has(value)) {return {strength: 1, method: ditherMethodCodes[value], steps: 0};}
    if (!isOptionsObject(value)) {throw wrongForm();}
    const object = snapshot(value);
    for (const key of Object.keys(object)) {
        if (!['method', 'strength', 'steps'].includes(key)) {throw invalid(key, `Invalid dither option '${key}': expected method, strength or steps.`);}
    }
    const methodName = object.method === undefined ? 'floyd-steinberg' : object.method;
    if (typeof methodName !== 'string' || !has(methodName)) {
        throw invalid('method', `Invalid dither.method: got ${describe(methodName)}; it must be 'floyd-steinberg', 'atkinson' or 'ordered'.`);
    }
    const strength = object.strength === undefined ? 1 : object.strength;
    if (typeof strength !== 'number' || !Number.isFinite(strength) || strength < 0 || strength > 1) {
        throw invalid('strength', `Invalid dither.strength: got ${describe(strength)}; it must be a number from 0 to 1.${asNumber(strength)}`);
    }
    if (object.steps !== undefined && methodName !== 'ordered') {
        throw invalid('steps', `Invalid dither.steps: only ordered dithering takes steps, so write dither: { method: 'ordered', steps }.`);
    }
    if (object.steps !== undefined && !ditherSteps.includes(object.steps)) {
        throw invalid('steps', `Invalid dither.steps: got ${describe(object.steps)}; it must be 2, 4, 8, 16, 32 or 64.${asNumber(object.steps)}`);
    }
    return {strength, method: ditherMethodCodes[methodName], steps: object.steps === undefined ? 0 : object.steps};
};

// ----- Palette and Clustering ----------------------------------------------------------------------------------------
// Palette and Clustering are classes (below). `instanceof` goes by a brand on the prototype, registered with Symbol.for
// under a key for this major version, so copies of any 5.x (the ES module and CommonJS builds, a bundler's duplicate, two
// minor versions in node_modules) recognise each other's values, and a 4.x value (a tagged Uint8Array) never passes.
// Functions read another copy's value only through its public fields.
const paletteBrand = Symbol.for('agglomerative-clustering/5/Palette');
const clusteringBrand = Symbol.for('agglomerative-clustering/5/Clustering');
// 4.x's tag on its palettes (a Uint8Array with a hidden colorSpace), read only to keep their colour space.
const legacyPaletteTag = Symbol.for('agglomerative-clustering.palette');
const branded = (value, brand) => value !== null && (typeof value === 'object' || typeof value === 'function') && value[brand] === true;
export const isPalette = (value) => branded(value, paletteBrand);
export const isClustering = (value) => branded(value, clusteringBrand);

// ----- Encoded image files -------------------------------------------------------------------------------------------
// A bare Uint8Array is taken to be raw RGBA pixels, so the commonest mistake is handing over the bytes of an image *file*
// (fs.readFile, fetch().arrayBuffer()): it passes as pixels whenever its length is a multiple of 4 and gives a palette of
// nonsense. The signatures of the common formats are recognised so that it is reported instead. Only a bare Uint8Array is
// looked at: an ImageData or a { data, format } object has said what its bytes are, so it is never second-guessed, and a
// bare array that really is raw pixels can be passed as { data, format: 'rgba' } to say so.
//
// Decoding is left to the caller: the library has no decoders and no dependency on one (PRINCIPLES "Settled
// decisions"), and the guides' "Decoding image files" gives a recipe per environment, which the message points to.
const ascii = (bytes, at, text) => {
    for (let i = 0; i < text.length; i++) {if (bytes[at + i] !== text.charCodeAt(i)) {return false;}}
    return true;
};

// The name of the encoded image format `bytes` starts with, or null. Signatures are long enough, or have enough structure
// beyond the first few bytes, that raw pixels all but never match.
export const sniffImageFormat = (bytes) => {
    const length = bytes.length;
    if (length >= 8 && bytes[0] === 0x89 && ascii(bytes, 1, 'PNG') && bytes[4] === 0x0D && bytes[5] === 0x0A && bytes[6] === 0x1A && bytes[7] === 0x0A) {return 'PNG';}
    // JPEG: FF D8, then a first segment: a marker that has a length (not a restart or a stuffed byte) and a length that fits
    if (length >= 6 && bytes[0] === 0xFF && bytes[1] === 0xD8 && bytes[2] === 0xFF && bytes[3] >= 0xC0 && bytes[3] <= 0xFE && !(bytes[3] >= 0xD0 && bytes[3] <= 0xD9)
        && (bytes[4] << 8 | bytes[5]) >= 2 && 4 + (bytes[4] << 8 | bytes[5]) <= length) {return 'JPEG';}
    if (length >= 6 && (ascii(bytes, 0, 'GIF87a') || ascii(bytes, 0, 'GIF89a'))) {return 'GIF';}
    if (length >= 12 && ascii(bytes, 0, 'RIFF') && ascii(bytes, 8, 'WEBP')) {return 'WebP';}
    // BMP: 'BM', then the file's own length and two zero reserved fields, and a known header size
    if (length >= 18 && bytes[0] === 0x42 && bytes[1] === 0x4D && bytes[6] === 0 && bytes[7] === 0 && bytes[8] === 0 && bytes[9] === 0
        && (bytes[2] | (bytes[3] << 8) | (bytes[4] << 16) | (bytes[5] << 24)) === length && [12, 40, 52, 56, 64, 108, 124].includes(bytes[14]) && bytes[15] === 0 && bytes[16] === 0 && bytes[17] === 0) {return 'BMP';}
    // TIFF: a byte order mark and 42, then the offset of the first directory, which must lie in the file and start with a plausible entry count
    if (length >= 12) {
        const little = bytes[0] === 0x49 && bytes[1] === 0x49 && bytes[2] === 0x2A && bytes[3] === 0;
        const big = bytes[0] === 0x4D && bytes[1] === 0x4D && bytes[2] === 0 && bytes[3] === 0x2A;
        if (little || big) {
            const u16 = (at) => (little ? bytes[at] | (bytes[at + 1] << 8) : (bytes[at] << 8) | bytes[at + 1]);
            const offset = little ? (bytes[4] | (bytes[5] << 8) | (bytes[6] << 16) | (bytes[7] << 24)) >>> 0 : ((bytes[4] << 24) | (bytes[5] << 16) | (bytes[6] << 8) | bytes[7]) >>> 0;
            if (offset >= 8 && offset + 2 <= length && u16(offset) >= 1 && u16(offset) <= 4096) {return 'TIFF';}
        }
    }
    // ISO base media: a 'ftyp' box, then a brand
    if (length >= 12 && ascii(bytes, 4, 'ftyp')) {
        if (ascii(bytes, 8, 'avif') || ascii(bytes, 8, 'avis')) {return 'AVIF';}
        if (['heic', 'heix', 'hevc', 'hevx', 'heim', 'heis', 'mif1', 'msf1'].some((brand) => ascii(bytes, 8, brand))) {return 'HEIC';}
    }
    return null;
};

// Reads a clustering's header, or throws if it isn't a clustering this version can read. Clusterings start with the
// magic byte 0xAC and their version number (2 or 3). Clusterings from 1.x had no header and could only be recognised by
// their length, which many other byte strings share (a palette of the right size passed as a clustering was accepted
// and gave nonsense), so they are no longer read.
//   version 2: [0xAC, 2, colour space, precision], then 9-byte records of colours
//   version 3: [0xAC, 3, header length, record length, colour space, precision, weight unit, weight shift,
//              total weight (u32 LE), 0, grouped error (f32 LE, from header length 17), ...], then records of
//              colours, parent index, lighter weight and cost; from 3.0.0-beta.2 the header holds a checksum (bytes 17-20)
export const latestVersion = 3;

// The version of stored data (clusterings) this build writes. It reads this one and format 2 (see readHeader). Unlike
// `version`, it changes only when the stored format does, so a 3.x release that keeps the format keeps this number.
export const formatVersion = latestVersion;

// ----- Checksums -----------------------------------------------------------------------------------------------------
// From 3.0.0-beta.2, a version 3 header holds the CRC-32 of the whole clustering (bytes 17-20, read as zeros while it is
// computed; see src/clustering.cpp). 0 means none: beta.1 wrote zeros there. A clustering is checked the first time it
// is used, and the arrays that passed (and the ones this library made) are remembered, so cutting one clustering
// again and again checks it once. Changing a clustering's bytes after that is not detected here, but the records are
// also checked as they are replayed, so it still can't give a palette of the wrong size.
const checksumAt = 17;
// Computed 8 bytes at a time with eight tables (slicing-by-8), about 4 times faster than byte by byte: a clustering of a
// photo is 1-2 MB, and is checked the first time it is used.
let crcTables = null;
const crc32 = (bytes) => {
    if (!crcTables) {
        crcTables = Array.from({length: 8}, () => new Uint32Array(256));
        for (let n = 0; n < 256; n++) {
            let c = n;
            for (let b = 0; b < 8; b++) {c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1;}
            crcTables[0][n] = c >>> 0;
        }
        for (let n = 0; n < 256; n++) {
            for (let t = 1; t < 8; t++) {crcTables[t][n] = (crcTables[t - 1][n] >>> 8) ^ crcTables[0][crcTables[t - 1][n] & 0xFF];}
        }
    }
    const [t0, t1, t2, t3, t4, t5, t6, t7] = crcTables;
    let crc = 0xFFFFFFFF;
    const byte = (i) => (i >= checksumAt && i < checksumAt + 4 ? 0 : bytes[i]);
    let i = 0;
    // The checksum field lies in the first 24 bytes, which go byte by byte; the rest 8 at a time.
    for (; i < Math.min(24, bytes.length); i++) {crc = t0[(crc ^ byte(i)) & 0xFF] ^ (crc >>> 8);}
    const end = bytes.length - 7;
    for (; i < end; i += 8) {
        const a = (crc ^ (bytes[i] | (bytes[i + 1] << 8) | (bytes[i + 2] << 16) | (bytes[i + 3] << 24))) >>> 0;
        crc = t7[a & 0xFF] ^ t6[(a >>> 8) & 0xFF] ^ t5[(a >>> 16) & 0xFF] ^ t4[a >>> 24]
            ^ t3[bytes[i + 4]] ^ t2[bytes[i + 5]] ^ t1[bytes[i + 6]] ^ t0[bytes[i + 7]];
    }
    for (; i < bytes.length; i++) {crc = t0[(crc ^ bytes[i]) & 0xFF] ^ (crc >>> 8);}
    return (crc ^ 0xFFFFFFFF) >>> 0;
};
const checked = new WeakSet();
const damaged = () => fail('invalid-clustering', "Invalid clustering: its bytes are damaged (the checksum doesn't match): it was truncated, changed or mixed up with other data after buildClustering made it. Cluster the image again.", 'clustering');

// The message for bytes that aren't a clustering: 1.x clusterings are mentioned only for bytes that could be one (no header,
// and a length of 0 or 3 more than a multiple of 9).
const notAClustering = (clustering) => {
    const length = clustering.length;
    // No bytes at all is not a 1.x clustering that lost its header: there is nothing to read.
    if (length === 0) {
        return fail('invalid-clustering', "Invalid clustering: it is empty (no bytes). A clustering comes from buildClustering, even for an image with no visible pixels.", 'clustering');
    }
    if (clustering[0] !== 0xAC && (length % 9 === 0 || length % 9 === 3)) {
        return fail('invalid-clustering', "Invalid clustering: not a clustering from buildClustering. If it was stored by agglomerative-clustering 1.x, that format is no longer read: cluster the image again.", 'clustering');
    }
    if (clustering[0] === 0xAC && length >= 2 && (clustering[1] === 2 || clustering[1] === 3)) {
        return fail('invalid-clustering', `Invalid clustering: it starts like a format ${clustering[1]} clustering, but its length or header doesn't fit one (${counted(length, 'byte', 'bytes')}): it was probably truncated or damaged. Cluster the image again.`, 'clustering');
    }
    return fail('invalid-clustering', `Invalid clustering: not a clustering from buildClustering (${counted(length, 'byte', 'bytes')} that ${length === 1 ? "doesn't" : "don't"} start with a clustering header).`, 'clustering');
};

// `clustering` is a Uint8Array (the classes call this with their own copy).
export const readHeader = (clustering) => {
    const length = clustering.length;
    if (length >= 4 && clustering[0] === 0xAC) {
        const version = clustering[1];
        if (version === 2 && clustering[2] <= 1 && (length === 4 || length % 9 === 7)) {
            return {version, colorSpace: clustering[2], precision: clustering[3], transparent: 0, headerLength: 4, recordLength: 9, merges: length === 4 ? 0 : (length - 7) / 9};
        }
        if (version === 3 && length >= 13) {
            const headerLength = clustering[2], recordLength = clustering[3];
            // Header lengths are 22 (every release) or 13 (the fixture from before 3.0.0-beta.1, kept readable by the format
            // rules), or longer from a later release that adds fields. 14 to 20 was never written: it is a damaged length, which
            // would also put the checksum field out of reach, so the checksum couldn't catch it.
            if ((headerLength === 13 || headerLength >= checksumAt + 4) && recordLength >= 21 && headerLength <= length) {
                // A header field with a fixed set of meanings (colour space, weight unit) that holds a value this version
                // doesn't know is how a later release would add one, so it asks for an upgrade rather than misreading it.
                if (clustering[4] > 1 || clustering[6] > 1) {
                    throw fail('unsupported-version', "Unsupported clustering: it uses a colour space or weight unit that this version of agglomerative-clustering does not know. If it came from a newer version, upgrade the package; otherwise it is damaged.", 'clustering');
                }
                const merges = length < headerLength + 3 ? 0 : Math.floor((length - headerLength - 3) / recordLength);
                const padding = length < headerLength + 3 ? length - headerLength : length - headerLength - 3 - merges * recordLength;
                if (padding < 9) {
                    // A 13-byte header (from before 3.0.0-beta.1) has no checksum field. A damaged header length of 13 skips this
                    // check, but then the records don't line up, which the replay reports.
                    if (!checked.has(clustering) && headerLength >= checksumAt + 4) {
                        const stored = (clustering[checksumAt] | (clustering[checksumAt + 1] << 8) | (clustering[checksumAt + 2] << 16) | (clustering[checksumAt + 3] << 24)) >>> 0;
                        if (stored !== 0 && stored !== crc32(clustering)) {throw damaged();}
                        checked.add(clustering);
                    }
                    return {version, colorSpace: clustering[4], precision: clustering[5], transparent: clustering[12], headerLength, recordLength, merges};
                }
            }
        }
        if (version > latestVersion) {
            throw fail('unsupported-version', `Unsupported clustering: format version ${version} is newer than this version of agglomerative-clustering reads. Upgrade the package.`, 'clustering');
        }
    }
    throw notAClustering(clustering);
};

// Palettes are flat RGB bytes. An empty palette is allowed: it is what buildPalette gives for a fully transparent
// image, and quantize maps such an image the same way. `argument` names the argument in errors. Bytes that start like a
// stored clustering and aren't a palette get a hint, since a stored clustering is the commonest wrong bytes to pass.
const clusteringLike = (bytes) => bytes.length >= 2 && bytes[0] === 0xAC && (bytes[1] === 2 || bytes[1] === 3)
    ? ' These bytes look like a stored clustering: cut it first, new Clustering(bytes).getPalette(k).' : '';
const checkPaletteBytes = (palette, argument = 'palette') => {
    if (Array.isArray(palette) && palette.some((value) => Array.isArray(value) || ArrayBuffer.isView(value))) {
        throw fail('invalid-argument', "Invalid palette: a plain array must be flat RGB bytes, integers from 0 to 255, not an array of [r, g, b] colours. Flatten it first: colours.flat().", argument);
    }
    if (palette.length % 3 !== 0) {
        throw fail('invalid-argument', `Invalid palette: length must be a multiple of 3 (flat RGB bytes).${clusteringLike(palette)}`, argument);
    }
    // Typed arrays are bytes already. A plain array is copied into bytes, which would turn strings into numbers and 300
    // into 44 without a word, so it must hold byte values.
    if (Array.isArray(palette)) {
        for (const value of palette) {
            if (!Number.isInteger(value) || value < 0 || value > 255) {
                throw fail('invalid-argument', "Invalid palette: a plain array must be flat RGB bytes, integers from 0 to 255 (not an array of [r, g, b] colours).", argument);
            }
        }
    }
};
const isByteList = (value) => isUint8Array(value) || isUint8ClampedArray(value) || Array.isArray(value);
const checkColorSpace = (colorSpace) => {
    if (!colorSpaces.includes(colorSpace)) {throw fail('invalid-argument', `Invalid colorSpace: got ${describe(colorSpace)}; it must be 'rgb' or 'oklab'.`, 'colorSpace');}
    return colorSpace;
};
// The colour space a 4.x Palette (a Uint8Array with hidden tags) was made in, read so an OKLab palette handed over by a
// dependency still on 4.x keeps matching in OKLab. A bridge between majors, not a promise; it never makes 4.x values pass
// `instanceof`.
const legacyPaletteSpace = (bytes) => {
    try {
        return bytes[legacyPaletteTag] === true && colorSpaces.includes(bytes.colorSpace) ? bytes.colorSpace : undefined;
    } catch (error) {return undefined;}
};

// Each value's own bytes and what was read from them, for this copy of the library: never posted or cloned, and never
// handed out (`bytes` gives a copy), so they can't change after the checks.
const state = new WeakMap();
// Node's console.log and util.inspect call this (other environments ignore it), so a value shows what it is.
const inspect = Symbol.for('nodejs.util.inspect.custom');
const notIterable = (name, what) => function () {
    throw new TypeError(`A ${name} is not a list of bytes: use ${name.toLowerCase()}.bytes (${what}); in tests, compare .bytes or .toJSON().`);
};
// Defines the public fields as own, enumerable, read-only properties, so a structured clone carries them and `toEqual`
// compares them. `bytes` is an accessor that copies on each read: changing what it gives changes nothing.
const publish = (value, bytes, fields) => {
    const properties = {bytes: {get: () => bytes.slice(), enumerable: true}};
    for (const [key, field] of Object.entries(fields)) {properties[key] = {value: field, enumerable: true};}
    Object.defineProperties(value, properties);
};

// A palette: flat RGB bytes and the colour space they were made in, which is where they are matched.
export class Palette {
    constructor(source, colorSpace) {
        let bytes, space;
        if (colorSpace !== undefined) {checkColorSpace(colorSpace);}
        if (isPalette(source)) {
            const own = state.get(source);
            bytes = own ? own.bytes : Uint8Array.from(source.bytes);
            space = colorSpace !== undefined ? colorSpace : checkColorSpace(own ? own.colorSpace : source.colorSpace);
            if (!own) {checkPaletteBytes(bytes);}
        } else if (isClustering(source)) {
            throw fail('invalid-argument', "Invalid palette: this is a clustering, not a palette. Cut a palette from it with clustering.getPalette(k).", 'palette');
        } else if (isOptionsObject(source) && 'bytes' in source) {
            // toJSON()'s output or a structured clone of a Palette; other keys (size) are ignored, and worked out again.
            const saved = source.bytes;
            if (!isByteList(saved)) {throw fail('invalid-argument', "Invalid palette: a saved palette's bytes must be flat RGB bytes (a Uint8Array or an array of byte values).", 'palette');}
            checkPaletteBytes(saved);
            bytes = Uint8Array.from(saved);
            space = colorSpace !== undefined ? colorSpace : source.colorSpace === undefined ? 'rgb' : checkColorSpace(source.colorSpace);
        } else if (isByteList(source)) {
            checkPaletteBytes(source);
            bytes = Uint8Array.from(source);
            const legacy = legacyPaletteSpace(source);
            space = colorSpace !== undefined ? colorSpace : legacy !== undefined ? legacy : 'rgb';
        } else {
            throw fail('invalid-argument', `Invalid palette: got ${describe(source)}; it must be flat RGB bytes (a Uint8Array or an array of byte values), or a saved palette { bytes, colorSpace }.`, 'palette');
        }
        state.set(this, {bytes, colorSpace: space});
        publish(this, bytes, {colorSpace: space, size: bytes.length / 3});
    }

    static [Symbol.hasInstance](value) {return isPalette(value);}

    toJSON() {
        const own = state.get(this);
        return {bytes: Array.from(own ? own.bytes : this.bytes), colorSpace: own ? own.colorSpace : this.colorSpace};
    }
}
Object.defineProperty(Palette.prototype, paletteBrand, {value: true});
Object.defineProperty(Palette.prototype, Symbol.iterator, {value: notIterable('Palette', 'a Uint8Array of flat RGB bytes'), writable: true, configurable: true});
Object.defineProperty(Palette.prototype, inspect, {value(depth, options, nodeInspect) {
    const own = state.get(this);
    const bytes = own ? own.bytes : this.bytes;
    return `Palette(${this.colorSpace}, ${counted(bytes.length / 3, 'colour', 'colours')}) ${typeof nodeInspect === 'function' ? nodeInspect(bytes, options) : `[${counted(bytes.length, 'byte', 'bytes')}]`}`;
}, configurable: true});

// A palette this library made: its bytes are already checked and its own.
export const makePalette = (bytes, colorSpace) => {
    const palette = Object.create(Palette.prototype);
    state.set(palette, {bytes, colorSpace});
    publish(palette, bytes, {colorSpace, size: bytes.length / 3});
    return palette;
};

// ----- Base64, for a clustering's toJSON ------------------------------------------------------------------------------
// Uint8Array.prototype.toBase64 and Uint8Array.fromBase64 where the engine has them, else a small coder (no Buffer, so it
// runs in browsers).
const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
const toBase64 = (bytes) => {
    if (typeof bytes.toBase64 === 'function') {return bytes.toBase64();}
    let text = '';
    for (let i = 0; i < bytes.length; i += 3) {
        const a = bytes[i], b = i + 1 < bytes.length ? bytes[i + 1] : 0, c = i + 2 < bytes.length ? bytes[i + 2] : 0;
        const n = (a << 16) | (b << 8) | c;
        text += alphabet[n >> 18] + alphabet[(n >> 12) & 63]
            + (i + 1 < bytes.length ? alphabet[(n >> 6) & 63] : '=') + (i + 2 < bytes.length ? alphabet[n & 63] : '=');
    }
    return text;
};
let reverse = null;
const fromBase64 = (text) => {
    const bad = () => fail('invalid-clustering', "Invalid clustering: a saved clustering's bytes must be the base64 text that clustering.toJSON() writes.", 'clustering');
    if (typeof Uint8Array.fromBase64 === 'function') {
        try {return Uint8Array.fromBase64(text);} catch (error) {throw bad();}
    }
    if (!reverse) {
        reverse = new Int16Array(128).fill(-1);
        for (let i = 0; i < alphabet.length; i++) {reverse[alphabet.charCodeAt(i)] = i;}
    }
    const clean = text.replace(/[\t\n\f\r ]+/g, '');
    if (clean.length % 4 !== 0 || /=[^=]|={3,}$/.test(clean)) {throw bad();}
    const padding = clean.endsWith('==') ? 2 : clean.endsWith('=') ? 1 : 0;
    const bytes = new Uint8Array(clean.length / 4 * 3 - padding);
    let at = 0;
    for (let i = 0; i < clean.length; i += 4) {
        let n = 0;
        for (let j = 0; j < 4; j++) {
            const code = clean.charCodeAt(i + j);
            const value = code === 61 && i + j >= clean.length - padding ? 0 : code < 128 ? reverse[code] : -1;
            if (value < 0) {throw bad();}
            n = (n << 6) | value;
        }
        if (at < bytes.length) {bytes[at++] = n >> 16;}
        if (at < bytes.length) {bytes[at++] = (n >> 8) & 255;}
        if (at < bytes.length) {bytes[at++] = n & 255;}
    }
    return bytes;
};

// ----- Cutting a clustering --------------------------------------------------------------------------------------------
// The records are replayed in split order (see the clustering format in CLAUDE.md), and checked as they are, exactly as
// _get_palette_from_clustering and _get_palette_weights check them in C++, so a damaged clustering is rejected the same
// way, and can't cut to more than k colours: test/js-cut.test.js compares the two at every k. A palette colour can belong
// to several clusters (two clusters can share an 8-bit colour), so each colour keeps a count of the clusters that have it.
// A colour whose last cluster splits into colours already listed leaves the palette: its slot is marked and dropped at
// the end, which keeps the order of the rest.
const u32 = (bytes, at) => (bytes[at] | (bytes[at + 1] << 8) | (bytes[at + 2] << 16) | (bytes[at + 3] << 24)) >>> 0;
const damagedRecords = () => fail('invalid-clustering', "Invalid clustering: its records don't fit together, so it is damaged or isn't a clustering. Cluster the image again.", 'clustering');
const gone = -1;

// Returns {palette, weights}: the palette as bytes, and with `withWeights` each colour's weight in pixels. The colours are
// kept in an open-addressing table of typed arrays (key, slot, cluster count), which is about four times faster than a
// Map of objects on a clustering of a million colours (bench/spikes/api-5/js-cut-speed.mjs).
const cut = (bytes, header, k, withWeights) => {
    const body = header.headerLength, record = header.recordLength, v3 = header.version >= 3;
    const empty = header.version === 2 ? bytes.length === 4 : bytes.length < body + 3;
    if (empty) {return {palette: new Uint8Array(0), weights: new Float64Array(0)};}
    const key = (at) => (bytes[at] << 16) | (bytes[at + 1] << 8) | bytes[at + 2];
    const splits = Math.min(k - 1, header.merges);

    // Each split lists at most two colours, so the table never holds more than 1 + 2 * splits, and is at least twice that.
    const most = 1 + 2 * splits;
    let bits = 4;
    while ((1 << bits) < 2 * most) {bits++;}
    const shift = 32 - bits, mask = (1 << bits) - 1;
    const keys = new Int32Array(1 << bits).fill(-1), slots = new Int32Array(1 << bits), counts = new Int32Array(1 << bits);
    // The table position of colour `c`: where it is, or the empty place it would go.
    const place = (c) => {
        let p = Math.imul(c, 0x9E3779B1) >>> shift;
        while (keys[p] !== c && keys[p] !== -1) {p = (p + 1) & mask;}
        return p;
    };
    // order[slot]: the colour in each palette slot (or `gone`).
    const order = new Int32Array(most);
    let used = 0;
    const list = (c, p, slot) => {keys[p] = c; slots[p] = slot; counts[p] = 1;};
    const root = key(body);
    order[used++] = root;
    list(root, place(root), 0);
    // From version 3: each cluster's colour (and weight) by split-order index, to check the parent indices.
    const colour = v3 ? new Int32Array(1 + splits) : null;
    const weight = withWeights ? new Uint32Array(1 + splits) : null;
    if (v3) {colour[0] = root;}
    if (withWeights) {weight[0] = u32(bytes, 8);}
    let removed = 0;

    for (let i = 0; i < splits; i++) {
        const at = body + 3 + record * i;
        const parent = key(at), heavy = key(at + 3), light = key(at + 6);
        if (v3) {
            const index = u32(bytes, at + 9);
            if (index > i || colour[index] !== parent) {throw damagedRecords();}
            colour[index] = heavy;
            colour[i + 1] = light;
            if (withWeights) {
                const lightWeight = u32(bytes, at + 13);
                if (lightWeight > weight[index]) {throw damagedRecords();}
                weight[index] -= lightWeight;
                weight[i + 1] = lightWeight;
            }
        }
        const found = place(parent);
        if (keys[found] !== parent || counts[found] === 0) {throw damagedRecords();}
        const slot = slots[found];
        const freed = --counts[found] === 0;
        const heavier = place(heavy);
        if (keys[heavier] === heavy && counts[heavier] > 0) {
            counts[heavier]++;
            if (freed) {order[slot] = gone; removed++;}
        } else if (freed) {
            order[slot] = heavy;
            list(heavy, heavier, slot);
        } else {
            list(heavy, heavier, used);
            order[used++] = heavy;
        }
        const lighter = place(light);
        if (keys[lighter] === light && counts[lighter] > 0) {counts[lighter]++;} else {
            list(light, lighter, used);
            order[used++] = light;
        }
    }

    // Slots in palette order, without the marked ones.
    const position = removed === 0 ? null : new Int32Array(used);
    const palette = new Uint8Array((used - removed) * 3);
    let j = 0;
    for (let slot = 0; slot < used; slot++) {
        const c = order[slot];
        if (c === gone) {continue;}
        if (position) {position[slot] = j;}
        palette[3 * j] = c >> 16;
        palette[3 * j + 1] = (c >> 8) & 255;
        palette[3 * j + 2] = c & 255;
        j++;
    }
    if (!withWeights) {return {palette, weights: null};}
    const pixels = 2 ** bytes[7] / (bytes[6] === 1 ? 255 : 1);
    const weights = new Float64Array(j);
    for (let id = 0; id <= splits; id++) {
        const p = place(colour[id]);
        if (keys[p] !== colour[id] || counts[p] === 0) {throw damagedRecords();}
        weights[position ? position[slots[p]] : slots[p]] += weight[id] * pixels;
    }
    return {palette, weights};
};

// The functions that report weights (swatches, the error curve) need a clustering from 3.x: 2.x recorded none. The others
// (palettes and mapping) still read 2.x clusterings.
const needsWeights = (header) => {
    if (header.version < 3) {
        throw fail('unsupported-version', `Unsupported clustering: format version ${header.version} (agglomerative-clustering ${header.version}.x) has no weights. Cluster the image again.`, 'clustering');
    }
};

// The cuts take no options: a clustering already says how it was made. Something passed anyway (say { colorSpace: 'oklab' },
// expecting it to apply) would be silently ignored, so it is an error. undefined is fine.
const noOptions = (name, extra) => {
    if (extra.some((value) => value !== undefined)) {
        throw fail('invalid-argument', `Invalid options: clustering.${name} takes none (a clustering already records its colour space, precision and cutoff). To map pixels with options, pass the palette to quantize(image, palette, options).`, 'options');
    }
};

// What a clustering holds, read from its header and records. `mse[k - 1]` is the mean squared error per channel of the
// k-colour clustering: each pixel's squared distance to its cluster's colour, weighted as in clustering, in 8-bit RGB
// values (RGB) or OKLab units (OKLab).
const readInfo = (bytes, header, maxColors) => {
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    const pixels = 2 ** bytes[7] / (bytes[6] === 1 ? 255 : 1);
    const total = view.getUint32(8, true);
    const mse = new Float64Array(maxColors), explained = new Float64Array(maxColors);
    // The error of the leaf clusters: what `precision` below 8 discarded by grouping colours (0 before it was recorded).
    let remaining = header.headerLength >= 17 ? view.getFloat32(13, true) : 0;
    if (maxColors > 0) {mse[maxColors - 1] = remaining / total / 3;}
    for (let i = header.merges - 1; i >= 0; i--) {
        remaining += view.getFloat32(header.headerLength + 3 + i * header.recordLength + 17, true);
        mse[i] = remaining / total / 3;
    }
    // Errors are sums of squares, so a cost that is negative or not a number can only come from damaged bytes (a clustering
    // from 3.0.0-beta.1 has no checksum to catch them first).
    for (let i = 0; i < maxColors; i++) {
        if (!(mse[i] >= 0) || !Number.isFinite(mse[i])) {throw fail('invalid-clustering', "Invalid clustering: its recorded errors are not valid numbers, so it is damaged. Cluster the image again.", 'clustering');}
    }
    // The share of the image's variance each palette size keeps; 1 throughout for an image of one colour.
    for (let i = 0; i < maxColors; i++) {
        explained[i] = mse[0] > 0 ? Math.max(0, Math.min(1, 1 - mse[i] / mse[0])) : 1;
    }
    return {
        formatVersion: header.version, colorSpace: colorSpaceName(header.colorSpace), precision: header.precision,
        transparent: header.transparent === 0 ? false : header.transparent, maxColors, totalWeight: total * pixels, mse, explained,
    };
};

// This copy's state for a clustering: its own, or for another copy's value (the other module system's build, a bundler's
// duplicate) one made from its public bytes, checked as new Clustering checks them.
const clusteringState = (value, name) => {
    if (isClustering(value)) {return state.get(value) || state.get(new Clustering(value.bytes));}
    throw fail('invalid-clustering', `Invalid clustering: ${name} was called without its clustering (this is ${value === undefined ? 'undefined' : describe(value)}). Call it as clustering.${name}(…).`, 'clustering');
};

const setUp = (value, bytes, header) => {
    const maxColors = header.merges + ((header.version === 2 ? bytes.length > 4 : bytes.length >= header.headerLength + 3) ? 1 : 0);
    const colorSpace = colorSpaceName(header.colorSpace);
    state.set(value, {bytes, header, colorSpace, maxColors});
    publish(value, bytes, {formatVersion: header.version, colorSpace, maxColors});
};

// A clustering: the whole hierarchy of an image's colours, cut to any number of colours on any thread, in JavaScript.
export class Clustering {
    constructor(source, ...extra) {
        if (extra.length > 0 && extra.some((value) => value !== undefined)) {
            throw fail('invalid-clustering', "Invalid clustering: new Clustering takes one argument, the bytes or a saved clustering. To view part of a buffer, pass new Uint8Array(buffer, offset, length).", 'clustering');
        }
        let bytes;
        if (isClustering(source)) {
            const own = state.get(source);
            if (own) {
                // Its bytes are checked and never change, so the new value shares them.
                state.set(this, own);
                publish(this, own.bytes, {formatVersion: own.header.version, colorSpace: own.colorSpace, maxColors: own.maxColors});
                return;
            }
            bytes = source.bytes;
            // Another copy's accessor gives a fresh copy, but a value that only carries the brand might not.
            if (isUint8Array(bytes)) {bytes = bytes.slice();}
            if (!isUint8Array(bytes)) {throw fail('invalid-clustering', "Invalid clustering: its bytes are not a Uint8Array.", 'clustering');}
        } else if (isUint8Array(source)) {
            bytes = source.slice();
        } else if (isPalette(source)) {
            throw fail('invalid-clustering', "Invalid clustering: this is a palette, not a clustering. Palettes come from buildPalette or clustering.getPalette(k); a clustering comes from buildClustering.", 'clustering');
        } else if (isOptionsObject(source) && 'bytes' in source) {
            // A structured clone ({ bytes, ... }) or toJSON()'s output ({ ..., bytes: base64 }); the other fields are
            // worked out from the bytes again, never trusted.
            const saved = source.bytes;
            if (typeof saved === 'string') {bytes = fromBase64(saved);}
            else if (isUint8Array(saved)) {bytes = saved.slice();}
            else {throw fail('invalid-clustering', "Invalid clustering: a saved clustering's bytes must be a Uint8Array, or the base64 text that toJSON() writes.", 'clustering');}
        } else if (isArrayBufferLike(source)) {
            throw fail('invalid-clustering', "Invalid clustering: got an ArrayBuffer; wrap it as bytes first, new Clustering(new Uint8Array(buffer)).", 'clustering');
        } else {
            throw fail('invalid-clustering', `Invalid clustering: got ${describe(source)}; expected its bytes (a Uint8Array), a saved clustering from toJSON(), or a structured clone of a Clustering.`, 'clustering');
        }
        setUp(this, bytes, readHeader(bytes));
    }

    static [Symbol.hasInstance](value) {return isClustering(value);}

    // The k-colour palette, in split order: the palette for k + 1 is the one for k with one colour split in two.
    getPalette(k, ...extra) {
        const own = clusteringState(this, 'getPalette');
        k = checkK(k);
        noOptions('getPalette', extra);
        return makePalette(cut(own.bytes, own.header, k, false).palette, own.colorSpace);
    }

    // The k-colour palette with each colour's weight (pixels, alpha-weighted) and its share of the image.
    getSwatches(k, ...extra) {
        const own = clusteringState(this, 'getSwatches');
        k = checkK(k);
        noOptions('getSwatches', extra);
        needsWeights(own.header);
        const {palette, weights} = cut(own.bytes, own.header, k, true);
        let total = 0;
        for (const weight of weights) {total += weight;}
        const shares = new Float64Array(weights.length);
        if (total > 0) {for (let i = 0; i < weights.length; i++) {shares[i] = weights[i] / total;}}
        return {palette: makePalette(palette, own.colorSpace), weights, shares};
    }

    getClusteringInfo(...extra) {
        const own = clusteringState(this, 'getClusteringInfo');
        noOptions('getClusteringInfo', extra);
        needsWeights(own.header);
        return readInfo(own.bytes, own.header, own.maxColors);
    }

    // Lossless, so JSON.stringify works (loggers, devtools, framework state), and new Clustering takes it back.
    toJSON() {
        const own = clusteringState(this, 'toJSON');
        return {formatVersion: own.header.version, colorSpace: own.colorSpace, maxColors: own.maxColors, bytes: toBase64(own.bytes)};
    }
}
Object.defineProperty(Clustering.prototype, clusteringBrand, {value: true});
Object.defineProperty(Clustering.prototype, Symbol.iterator, {value: notIterable('Clustering', 'a Uint8Array to store'), writable: true, configurable: true});
Object.defineProperty(Clustering.prototype, inspect, {value() {
    return `Clustering(${this.colorSpace}, format ${this.formatVersion}, ${counted(this.maxColors, 'colour', 'colours')})`;
}, configurable: true});

// A clustering this library has just made (here, or in its own worker thread): the bytes are taken as they are, without
// a copy, and without the checksum, which the code that wrote them has no reason to doubt. Its records are still checked
// as each cut replays them. Internal: neither entry exports it.
export const adoptClustering = (bytes) => {
    const clustering = Object.create(Clustering.prototype);
    checked.add(bytes);
    setUp(clustering, bytes, readHeader(bytes));
    return clustering;
};

// The internal bytes and space of the values a function is given, read before it awaits anything.

// A palette argument: a Palette (this copy's, or another's through its public fields), or flat RGB bytes, which match in
// RGB (or, for a 4.x Palette, in the space its tag names). Returns {bytes, colorSpace}; the bytes are the function's own.
export const paletteArgument = (value) => {
    if (isPalette(value)) {
        const own = state.get(value);
        return own || state.get(new Palette(value));
    }
    if (isClustering(value)) {
        throw fail('invalid-argument', "Invalid palette: this is a clustering, not a palette. Cut a palette from it first: clustering.getPalette(k).", 'palette');
    }
    if (isOptionsObject(value) && 'bytes' in value) {
        throw fail('invalid-argument', "Invalid palette: received a plain object, which is what a structured clone of a Palette becomes; rebuild it with new Palette(saved).", 'palette');
    }
    if (isByteList(value)) {
        checkPaletteBytes(value);
        const legacy = legacyPaletteSpace(value);
        return {bytes: Uint8Array.from(value), colorSpace: legacy !== undefined ? legacy : 'rgb'};
    }
    throw fail('invalid-argument', `Invalid palette: got ${describe(value)}; it must be a Palette, or flat RGB bytes (a Uint8Array or an array of byte values).`, 'palette');
};

// A clustering argument (chooseFrom's): a Clustering, this copy's or another's. Returns this copy's state for it.
export const clusteringArgument = (value) => {
    if (isClustering(value)) {return clusteringState(value, 'chooseFrom');}
    if (isPalette(value)) {
        throw fail('invalid-argument', "Invalid clustering: this is a palette, not a clustering. A clustering comes from buildClustering.", 'clustering');
    }
    if (isUint8Array(value)) {
        throw fail('invalid-argument', "Invalid clustering: received a Uint8Array; wrap stored bytes with new Clustering(bytes).", 'clustering');
    }
    if (isOptionsObject(value) && 'bytes' in value) {
        throw fail('invalid-argument', "Invalid clustering: received a plain object, which is what a structured clone of a Clustering becomes; rebuild it with new Clustering(saved).", 'clustering');
    }
    throw fail('invalid-argument', `Invalid clustering: got ${describe(value)}; it must be a Clustering, from buildClustering or new Clustering(bytes).`, 'clustering');
};

// Internal cuts for chooseFrom, which works on bytes.
export const cutBytes = (own, k) => cut(own.bytes, own.header, k, false).palette;
export const cutWeights = (own, k) => {
    needsWeights(own.header);
    return cut(own.bytes, own.header, k, true);
};
export const requireWeights = (own) => needsWeights(own.header);

// ----- Across the worker boundary ------------------------------------------------------------------------------------
// A structured clone of a Palette or a Clustering is a plain object, so values cross to and from the worker thread as small
// markers and are rebuilt on the other side: `mark` before posting (an argument, a result, or a property of a result),
// `revive` after receiving. A clustering is adopted (see adoptClustering): either side has just checked or made it.
export const MARK = '__agglomerativeClustering';
export const paletteMarker = (own) => ({[MARK]: 'palette', bytes: own.bytes, colorSpace: own.colorSpace});
export const clusteringMarker = (own) => ({[MARK]: 'clustering', bytes: own.bytes});
const markOne = (value) => {
    const own = state.get(value);
    if (own && isPalette(value)) {return paletteMarker(own);}
    if (own && isClustering(value)) {return clusteringMarker(own);}
    return value;
};
export const mark = (value) => {
    if (!value || typeof value !== 'object' || ArrayBuffer.isView(value)) {return value;}
    if (state.has(value)) {return markOne(value);}
    if (!isOptionsObject(value)) {return value;}
    return Object.fromEntries(Object.entries(value).map(([key, part]) => [key, markOne(part)]));
};
const reviveOne = (value) => {
    if (!value || typeof value !== 'object' || !value[MARK]) {return value;}
    if (value[MARK] === 'palette') {return makePalette(value.bytes, value.colorSpace);}
    return adoptClustering(value.bytes);
};
export const revive = (value) => {
    if (!value || typeof value !== 'object' || ArrayBuffer.isView(value)) {return value;}
    if (value[MARK]) {return reviveOne(value);}
    if (!isOptionsObject(value)) {return value;}
    for (const key of Object.keys(value)) {value[key] = reviveOne(value[key]);}
    return value;
};

// ----- Arguments both entries check ------------------------------------------------------------------------------------
// What the main entry checks about k and the options before it does any work, kept here so the worker entry runs the very same
// checks, in the same order, before it posts anything.
export const alphaModeCodes = {'ignore': 0, 'weight': 1};

// Returns k, validated. Any k above the number of colours means all of them, so it is capped at the largest value
// the WASM side holds (a larger one would overflow its int).
// `orPalette` is for quantize and quantizeToIndices, which also take a palette there (isPaletteArgument).
export const checkK = (k, orPalette) => {

    if (typeof k !== 'number' || !Number.isInteger(k) || k <= 0) {
        // A string is the usual slip (an input's `value`), so it gets its own fix.
        const got = typeof k === 'string' ? ` Got the string ${JSON.stringify(k.length > 20 ? `${k.slice(0, 20)}…` : k)}: convert it first, e.g. Number(input.value).`
            : typeof k === 'number' ? ` Got ${k}.` : ` Got ${k === null ? 'null' : typeof k}.`;
        const what = orPalette && typeof k !== 'number' ? 'a whole number of colours, 1 or more, or a palette (a Palette, or flat RGB bytes)' : 'a whole number of colours, 1 or more';
        throw fail('invalid-argument', `Invalid k: must be ${what}.${got}`, 'k');
    }
    return Math.min(k, 0x7FFFFFFF);

}

// quantize and quantizeToIndices take a number of colours or a palette in the same place. Anything that could be meant as a
// palette (a Palette, bytes, a plain array, a palette's clone, a clustering) is read as one, so it gets the palette's errors.
export const isPaletteArgument = (value) => isPalette(value) || isClustering(value) || isUint8Array(value) || isUint8ClampedArray(value) || Array.isArray(value)
    || (isOptionsObject(value) && 'bytes' in value);

// Validates `options` against the keys a function accepts and fills in defaults:
//   colorSpace: 'rgb' (default) or 'oklab', the space colours are clustered in (and matched in, when the same call
//               clusters); a palette matches in its own space, so a call given one refuses it
//   alpha:      'weight' (default) counts RGBA pixels in proportion to their opacity; 'ignore' counts every pixel
//   precision:  bits per channel, 1-8 (default 8, exact); lower values group similar colours before clustering
//   dither:     false (default), true or a strength in [0, 1] (Floyd-Steinberg), a method name, or { method, strength, steps } (see parseDither)
//   signal, onProgress: an AbortSignal and a progress callback, which make the clustering and the mapping run in slices
//               (see clusterInSlices and mapInSlices)
//   transparent: false (default), true (cutoff 128) or a cutoff from 1 to 255: pixels with alpha below it are left out of clustering (and the rest count whole);
//               indexed output also gives them their own entry, which counts towards k

// The clustering options, which a call that only maps refuses with a hint.
const clusteringSettings = ['precision', 'alpha', 'transparent'];
// What a call given a palette says about colorSpace, which a palette carries itself.
const paletteSpaceText = "Invalid options: colorSpace applies only where a call clusters; a palette matches in its own space: new Palette(bytes, 'oklab').";
// The settings of dither, which a caller may write as options of their own; naming one of these gets a pointer to the
// object form.
const ditherSettings = ['ditherMethod', 'ditherStrength', 'ditherSteps', 'method', 'strength', 'steps', 'mix'];

export const parseOptions = (options, allowed, image) => {

    if (options === undefined) {options = {};}
    if (!isOptionsObject(options)) {
        throw fail('invalid-argument', "Invalid options: expected an object.", 'options');
    }
    options = snapshot(options);
    for (const key of Object.keys(options)) {
        if (!allowed.includes(key)) {
            if (key === 'colorSpace' && allowed.includes('dither')) {throw fail('invalid-argument', paletteSpaceText, 'options.colorSpace');}
            const hint = key === 'width' ? " An image carries its own width: { data, format, width, height } (ImageData already has it)."
                : allowed.includes('dither') && ditherSettings.includes(key) ? ' Dithering settings go inside the dither option: dither: { method, strength, steps }.'
                : allowed.includes('dither') && clusteringSettings.includes(key) ? ` ${key} applies only where a call clusters the image: this call maps to colours that already exist.`
                : '';
            throw fail('invalid-argument', `Invalid option '${key}': expected one of ${allowed.join(', ')}.${hint}`, `options.${key}`);
        }
    }

    const colorSpace = options.colorSpace === undefined ? 'rgb' : options.colorSpace;
    if (!colorSpaces.includes(colorSpace)) {
        throw fail('invalid-argument', "Invalid colorSpace: must be 'rgb' or 'oklab'.", 'options.colorSpace');
    }

    const alpha = options.alpha === undefined ? 'weight' : options.alpha;
    if (!alphaModes.includes(alpha)) {
        throw fail('invalid-argument', "Invalid alpha: must be 'weight' or 'ignore'.", 'options.alpha');
    }

    const precision = options.precision === undefined ? 8 : options.precision;
    if (typeof precision !== 'number' || !Number.isInteger(precision) || precision < 1 || precision > 8) {
        throw fail('invalid-argument', "Invalid precision: must be an integer from 1 to 8.", 'options.precision');
    }

    const {strength: dither, method: ditherMethod, steps: ditherSteps} = parseDither(options.dither);

    // Dithering reads the image's own width (checked with the image). An image with no pixels has nothing to dither.
    const width = image && image.width > 0 ? image.width : 0;

    const signal = options.signal;
    if (signal !== undefined && (signal === null || typeof signal !== 'object' || typeof signal.aborted !== 'boolean' || typeof signal.addEventListener !== 'function')) {
        throw fail('invalid-argument', "Invalid signal: must be an AbortSignal.", 'options.signal');
    }
    const onProgress = options.onProgress;
    if (onProgress !== undefined && typeof onProgress !== 'function') {
        throw fail('invalid-argument', "Invalid onProgress: must be a function.", 'options.onProgress');
    }

    // The alpha cutoff for indexed output: 0 for none, else the pixels with alpha below it are transparent.
    const transparentOption = options.transparent === undefined ? false : options.transparent;
    const transparent = transparentOption === false ? 0 : transparentOption === true ? 128 : transparentOption;
    if (!Number.isInteger(transparent) || transparent < 0 || transparent > 255 || (transparent === 0 && transparentOption !== false)) {
        throw fail('invalid-argument', "Invalid transparent: must be a boolean or an integer alpha cutoff from 1 to 255.", 'options.transparent');
    }

    checkTransparentFormat(image, options);

    // A cutoff replaces opacity weighting (pixels count whole or not at all), so naming both would leave one of them ignored.
    if (transparent > 0 && options.alpha !== undefined) {
        throw fail('invalid-argument', "Invalid options: `transparent` replaces `alpha` (with a cutoff, pixels count whole or not at all), so give one or the other.", 'options');
    }

    return {colorSpace: colorSpaceCodes[colorSpace], colorSpaceGiven: options.colorSpace !== undefined, alpha: alphaModeCodes[alpha], precision, dither, ditherMethod, ditherSteps, width: dither > 0 && width > 0 ? width : 0, transparent, transparentGiven: options.transparent !== undefined, signal, onProgress};

};

const controlOptions = ['signal', 'onProgress'];
// `transparent: true` or a cutoff on a format with no alpha channel can't mean anything (no pixel is transparent), so it is
// an error rather than a silent no-op. Only the call's own options count: a clustering's stored cutoff never reaches here.
const checkTransparentFormat = (image, options) => {
    if (!image || hasAlpha(image.format) || options.transparent === undefined || options.transparent === false) {return;}
    const hint = image.format === 'rgbx' || image.format === 'bgrx' ? " If the fourth byte really is alpha, use 'rgba' or 'bgra'." : '';
    throw fail('invalid-argument', `Invalid transparent: '${image.format}' has no alpha, so no pixel can be transparent. Leave transparent out (false is accepted).${hint}`, 'options.transparent');
};

export const clusterOptions = ['colorSpace', 'precision', 'alpha', 'transparent', ...controlOptions];
export const quantizeOptions = [...clusterOptions, 'dither'];
export const mapOptions = ['dither', ...controlOptions];
export const quantizeIndexOptions = quantizeOptions;
export const mapIndexOptions = [...mapOptions, 'transparent'];
export const chooseOptions = ['colorSpace', 'signal'];

// A typed array passed as the image says neither its layout nor its size, so it is an error, which says what to pass
// instead: an encoded file is named as one, and a length that can't be RGBA gets a hint for RGB and grey.
export const bareImageError = (image) => {
    const kind = Object.prototype.toString.call(image).slice(8, -1);
    const size = image.byteLength.toLocaleString('en-US');
    if (isUint8Array(image) && !isDetached(image)) {
        const encoded = sniffImageFormat(image);
        if (encoded) {
            return fail('invalid-argument', `Invalid image: these bytes are an encoded ${encoded} file, not pixels. Decode them to pixels first and pass those as { data, format, width, height } ("Decoding image files" in the guides has a recipe for Node, browsers and edge runtimes).`, 'image');
        }
    }
    const fix = isUint8ClampedArray(image) ? " For imageData.data, pass the ImageData itself." : '';
    const layout = isUint8Array(image) && image.length % 4 !== 0
        ? " Its length isn't a multiple of 4, so it isn't RGBA: for RGB (3 bytes a pixel) use format: 'rgb'; grey has to be expanded to RGBA first."
        : sixteenBit(image);
    return fail('invalid-argument', `Invalid image: received a bare ${kind} (${size} bytes), which says neither its layout nor its size. Pass { data, format: 'rgba', width, height }, or an ImageData.${fix}${layout}`, 'image');
};

// An empty palette is what getPalette gives for an image with no visible pixels, and mapping such an image with it is
// fine. Mapping visible pixels to it has no answer (they would all come out black), so that is an error. `cutoff` is the
// alpha from which an RGBA pixel needs a colour.
export const checkNotEmpty = (palette, image, cutoff) => {
    if (palette.length > 0) {return;}
    const data = image.data;
    let visible = hasAlpha(image.format) ? false : data.length > 0;
    for (let i = 3; !visible && hasAlpha(image.format) && i < data.length; i += 4) {visible = data[i] >= cutoff;}
    if (visible) {throw fail('invalid-argument', "Invalid palette: it is empty, but the image has visible pixels to map to it.", 'palette');}
};

// What chooseFrom checks about its palette (the bytes paletteArgument read) and k, in order: the palette is not empty, k is a
// whole number of colours and no more than the palette has. Returns k.
export const checkChoice = (palette, k) => {
    if (palette.length === 0) {
        throw fail('invalid-argument', "Invalid palette: it is empty; give at least one RGB entry (3 bytes).", 'palette');
    }
    const count = palette.length / 3;
    k = checkK(k);
    if (k > count) {
        throw fail('invalid-argument', `Invalid k: ${k} is more than the ${counted(count, 'entry', 'entries')} in the palette; use ${count} or fewer.`, 'k');
    }
    return k;
};
