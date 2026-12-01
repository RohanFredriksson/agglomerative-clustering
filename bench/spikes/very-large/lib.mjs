// Shared by the very-large-images spike: synthetic large images made strip by strip, so images over the 2 GB that one
// typed array and the WebAssembly module can comfortably hold never have to exist whole.
//   mosaic:  the 24 Kodak photos tiled (portrait ones turned), tile t is photo t mod 24, flipped by (t / 24) mod 4:
//            no colours beyond the photos' own (about 1.3 million in all), like a large photo of ordinary content.
//   shifted: the same tiles, each shifted in colour by 7 × tile index per channel (mod 256), as wasm-size/limits.mjs's
//            "photo": many more colours, a heavy case.
//   varied:  the same tiles with each tile's channels permuted ((t / 24) mod 6) and, for (t / 144) odd, inverted: many
//            colours (about 3.6 million at 101 MP) with no edges inside a tile beyond the photo's own (shifted wraps).
//   alpha:   mosaic with alpha 1..255 in a diagonal ramp per tile (partly transparent everywhere but the ramp's top).
import { KODAK_IMAGES, ensureImage, getImageRgba } from '../../../fixtures/kodak.js';

const TW = 768, TH = 512;
const PERMS = [[0, 1, 2], [0, 2, 1], [1, 0, 2], [1, 2, 0], [2, 0, 1], [2, 1, 0]];
let tiles;
export const loadTiles = async () => {
    if (tiles) {return tiles;}
    tiles = [];
    for (const k of KODAK_IMAGES) {
        const { rgba, width, height } = await getImageRgba(await ensureImage(k));
        if (width === TW) {tiles.push(rgba); continue;}
        const t = new Uint8Array(TW * TH * 4);   // portrait: turn 90° clockwise
        for (let y = 0; y < TH; y++) {for (let x = 0; x < TW; x++) {
            const s = 4 * ((height - 1 - x) * width + y), d = 4 * (y * TW + x);
            t[d] = rgba[s]; t[d + 1] = rgba[s + 1]; t[d + 2] = rgba[s + 2]; t[d + 3] = 255;
        }}
        tiles.push(t);
    }
    return tiles;
};

// Fills rows [y0, y1) of a width × height image of the given kind into out (RGBA, (y1 - y0) × width × 4 bytes).
export const fillRows = (kind, width, y0, y1, out) => {
    const cols = Math.ceil(width / TW);
    for (let y = y0; y < y1; y++) {
        const ty = Math.floor(y / TH), sy0 = y % TH;
        for (let x = 0; x < width; x++) {
            const tx = Math.floor(x / TW), t = ty * cols + tx, tile = tiles[t % 24], flip = Math.floor(t / 24) & 3;
            let sx = x % TW, sy = sy0;
            if (flip & 1) {sx = TW - 1 - sx;}
            if (flip & 2) {sy = TH - 1 - sy;}
            const s = 4 * (sy * TW + sx), d = 4 * ((y - y0) * width + x);
            if (kind === 'shifted') {
                const sh = (7 * t) & 255;
                out[d] = (tile[s] + sh) & 255; out[d + 1] = (tile[s + 1] + sh) & 255; out[d + 2] = (tile[s + 2] + sh) & 255; out[d + 3] = 255;
            } else if (kind === 'varied') {
                const p = PERMS[Math.floor(t / 24) % 6], inv = Math.floor(t / 144) & 1 ? 255 : 0;
                out[d] = inv ^ tile[s + p[0]]; out[d + 1] = inv ^ tile[s + p[1]]; out[d + 2] = inv ^ tile[s + p[2]]; out[d + 3] = 255;
            } else {
                out[d] = tile[s]; out[d + 1] = tile[s + 1]; out[d + 2] = tile[s + 2];
                out[d + 3] = kind === 'alpha' ? 1 + Math.floor(254 * ((x % TW) + (y % TH)) / (TW + TH - 2)) : 255;
            }
        }
    }
    return out;
};

export const makeImage = (kind, width, height) => {
    const data = new Uint8Array(width * height * 4);
    fillRows(kind, width, 0, height, data);
    return { data, format: 'rgba', width, height };
};

// Strips of `rows` rows (a multiple of 8, so ordered dithering lines up), as image objects sharing one buffer.
export function* strips(kind, width, height, rows = 512) {
    const buffer = new Uint8Array(width * rows * 4);
    for (let y = 0; y < height; y += rows) {
        const h = Math.min(rows, height - y), data = buffer.subarray(0, width * h * 4);
        fillRows(kind, width, y, y + h, data);
        yield { y, image: { data, format: 'rgba', width, height: h } };
    }
}

export const dist = async () => import(new URL('../../../dist/index.mjs', import.meta.url).href);
export const rss = () => `${(process.resourceUsage().maxRSS / 1024 / 1024).toFixed(2)} GB peak RSS`;
export const colours = (clustering) => clustering.length < 25 ? 0 : Math.floor((clustering.length - 25) / 21) + 1;
