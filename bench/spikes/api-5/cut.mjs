// A JavaScript cut of a stored clustering: a port of _get_palette_from_clustering and _get_palette_weights
// (src/clustering.cpp), for the 5.0 API spikes. It would sit behind readHeader (src/shared.js), which checks the
// header and the checksum first; the header checks of read_clustering are repeated here as the C++ does them.
//
// cut(bytes, k)                   → { palette: Uint8Array } or null where the C++ cut reports an invalid clustering
// cut(bytes, k, { weights: true }) → { palette, weights: Float64Array } or null (version 3 only, as in 4.x)

const u32 = (b, at) => (b[at] | (b[at + 1] << 8) | (b[at + 2] << 16) | (b[at + 3] << 24)) >>> 0;

function view(bytes) {
    const length = bytes.length;
    if (length < 4 || bytes[0] !== 0xAC) return null;
    if (bytes[1] === 2 && bytes[2] <= 1 && (length === 4 || length % 9 === 7)) {
        return { version: 2, empty: length === 4, body: 4, record: 9, merges: length === 4 ? 0 : (length - 7) / 9 };
    }
    if (bytes[1] === 3 && length >= 13) {
        const header = bytes[2], record = bytes[3];
        if (header < 13 || record < 21 || header > length || bytes[4] > 1) return null;
        const empty = length < header + 3;
        return { version: 3, empty, body: header, record, merges: empty ? 0 : Math.floor((length - header - 3) / record) };
    }
    return null;
}

export function cut(bytes, k, { weights: withWeights = false } = {}) {
    const v = view(bytes);
    if (!v) return null;
    if (withWeights && v.version < 3) return null;
    if (v.empty || k < 1) return withWeights ? { palette: new Uint8Array(0), weights: new Float64Array(0) } : { palette: new Uint8Array(0) };
    const key = (at) => (bytes[at] << 16) | (bytes[at + 1] << 8) | bytes[at + 2];
    const splits = Math.min(k - 1, v.merges);

    // Colours of the current clusters in palette order, each with a count of the clusters that have it.
    const order = [key(v.body)];
    const entries = new Map([[order[0], { slot: 0, clusters: 1 }]]);
    const listed = (c) => { const e = entries.get(c); return e && e.clusters > 0 ? e : null; };
    // From version 3: each cluster's colour (and weight) by split-order index, to check the parent indices.
    const colour = [key(v.body)];
    const weight = withWeights ? [u32(bytes, 8)] : null;
    let weightsValid = true;

    for (let i = 0; i < splits; i++) {
        const at = v.body + 3 + v.record * i;
        const parent = key(at), heavy = key(at + 3), light = key(at + 6);
        if (v.version >= 3) {
            const index = u32(bytes, at + 9);
            if (index > i || colour[index] !== parent) return null;
            colour[index] = heavy; colour.push(light);
            if (withWeights) {
                const lightWeight = u32(bytes, at + 13);
                if (lightWeight > weight[index]) weightsValid = false;
                weight[index] -= lightWeight; weight.push(lightWeight);
            }
        }
        const found = listed(parent);
        if (!found) return null;
        const slot = found.slot;
        const freed = --found.clusters === 0;
        const heavier = listed(heavy);
        if (heavier) {
            heavier.clusters++;
            if (freed) {
                order.splice(slot, 1);
                for (const e of entries.values()) if (e.clusters > 0 && e.slot > slot) e.slot--;
            }
        } else if (freed) {
            order[slot] = heavy; entries.set(heavy, { slot, clusters: 1 });
        } else {
            entries.set(heavy, { slot: order.length, clusters: 1 }); order.push(heavy);
        }
        const lighter = listed(light);
        if (lighter) lighter.clusters++;
        else { entries.set(light, { slot: order.length, clusters: 1 }); order.push(light); }
    }

    const palette = new Uint8Array(order.length * 3);
    order.forEach((c, j) => { palette[3 * j] = c >> 16; palette[3 * j + 1] = (c >> 8) & 255; palette[3 * j + 2] = c & 255; });
    if (!withWeights) return { palette };
    if (!weightsValid) return null;
    const pixels = 2 ** bytes[7] / (bytes[6] === 1 ? 255 : 1);
    const weights = new Float64Array(order.length);
    for (let id = 0; id < colour.length; id++) {
        const e = entries.get(colour[id]);
        if (!e || e.clusters === 0) return null;
        weights[e.slot] += weight[id] * pixels;
    }
    return { palette, weights };
}
