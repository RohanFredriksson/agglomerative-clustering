// The recipe, as a user would copy it: refine a cut of a clustering with k-means (Lloyd's algorithm).
// It runs from the clustering alone: the swatches of a finer cut stand in for the image's colours, weighted by pixels.
// Works in the clustering's own colour space (OKLab clusterings are refined in OKLab) and tags the result to match,
// so quantizeWithPalette maps it in the same space. The result is not a cut: it doesn't nest with other sizes.
import { Palette } from '../../../dist/index.mjs';

const toLinear = (c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
const toGamma = (c) => (c <= 0.0031308 ? 12.92 * c : 1.055 * c ** (1 / 2.4) - 0.055);
const linear = Array.from({ length: 256 }, (_, i) => toLinear(i / 255));

function toOklab(r, g, b) {
    r = linear[r]; g = linear[g]; b = linear[b];
    const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
    const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
    const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
    return [0.2104542553 * l + 0.7936177850 * m - 0.0040720468 * s,
        1.9779984951 * l - 2.4285922050 * m + 0.4505937099 * s,
        0.0259040371 * l + 0.7827717662 * m - 0.8086757660 * s];
}

function fromOklab(L, A, B) {
    const l = (L + 0.3963377774 * A + 0.2158037573 * B) ** 3;
    const m = (L - 0.1055613458 * A - 0.0638541728 * B) ** 3;
    const s = (L - 0.0894841775 * A - 1.2914855480 * B) ** 3;
    return [4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
        -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
        -0.0041960863 * l - 0.7034186147 * m + 1.7076147010 * s]
        .map((c) => Math.round(toGamma(Math.min(1, Math.max(0, c))) * 255));
}

/**
 * A k-colour palette refined from the clustering's cut. `detail` sets how many swatches per palette entry stand in for
 * the image (more is slower and closer to refining against every colour); `rounds` caps the k-means rounds.
 * `space` overrides the space it refines in (for the spike's measurements only).
 */
export async function refinePalette(clustering, k, { rounds = 10, detail = 64, space } = {}) {
    const start = await clustering.getPalette(k);
    const colorSpace = start.colorSpace, n = start.length / 3;
    const fine = await clustering.getSwatches(Math.min(detail * n, 1 << 24));
    const oklab = (space ?? colorSpace) === 'oklab';
    const coords = (bytes) => {
        const out = new Float64Array(bytes.length);
        for (let i = 0; i < bytes.length; i += 3) {
            out.set(oklab ? toOklab(bytes[i], bytes[i + 1], bytes[i + 2]) : [bytes[i], bytes[i + 1], bytes[i + 2]], i);
        }
        return out;
    };
    const points = coords(fine.palette), weights = fine.weights, centres = coords(start);
    const label = new Int32Array(weights.length).fill(-1);
    for (let round = 0; round < rounds; round++) {
        let moved = 0;
        const sums = new Float64Array(n * 3), totals = new Float64Array(n);
        for (let i = 0; i < weights.length; i++) {
            const x = points[i * 3], y = points[i * 3 + 1], z = points[i * 3 + 2];
            let best = Infinity, bestJ = 0;
            for (let j = 0; j < n; j++) {
                const dx = x - centres[j * 3], dy = y - centres[j * 3 + 1], dz = z - centres[j * 3 + 2];
                const d = dx * dx + dy * dy + dz * dz;
                if (d < best) {best = d; bestJ = j;}
            }
            if (label[i] !== bestJ) {label[i] = bestJ; moved++;}
            sums[bestJ * 3] += weights[i] * x; sums[bestJ * 3 + 1] += weights[i] * y; sums[bestJ * 3 + 2] += weights[i] * z;
            totals[bestJ] += weights[i];
        }
        if (!moved) {break;}
        for (let j = 0; j < n; j++) {
            if (totals[j]) {for (let c = 0; c < 3; c++) {centres[j * 3 + c] = sums[j * 3 + c] / totals[j];}}
        }
    }
    const bytes = new Uint8Array(n * 3);
    for (let j = 0; j < n; j++) {
        const [x, y, z] = [centres[j * 3], centres[j * 3 + 1], centres[j * 3 + 2]];
        bytes.set(oklab ? fromOklab(x, y, z) : [x, y, z].map((v) => Math.min(255, Math.max(0, Math.round(v)))), j * 3);
    }
    return new Palette(bytes, colorSpace);
}
