// The checks the 5.0 review asked for before a JavaScript cut can be relied on (bench/spikes/api-5/cut.mjs), each
// against the shipped WebAssembly cut in dist/index.mjs:
//   1. large k on kodim14, where different clusters share an 8-bit colour (from k = 50,271; test/large-k.test.js);
//   2. every bit of a stored clustering flipped, with the checksum zeroed so the records reach the cut (as
//      test/integrity.test.js does): the port must accept and reject exactly what the C++ does, and agree on what it accepts;
//   3. version 2 clusterings (fixtures/clusterings/v2.bin), palettes only, as 4.x reads them.
//
//   node bench/spikes/api-5/checks.mjs > bench/spikes/api-5/results-checks.txt
import { readFileSync } from 'node:fs';
import { buildClustering, Clustering } from '../../../dist/index.mjs';
import { KODAK_IMAGES, ensureImage, getImageRgba } from '../../../fixtures/kodak.js';
import { cut } from './cut.mjs';

const same = (a, b) => a.length === b.length && a.every((v, i) => v === b[i]);
const fixture = (name) => new Uint8Array(readFileSync(new URL(`../../../fixtures/clusterings/${name}`, import.meta.url)));

// What 4.x gives: { palette, weights? } or the error code it throws.
async function shipped(bytes, k, weights) {
    try {
        const c = new Clustering(bytes);
        if (weights) { const s = await c.getSwatches(k); return { palette: s.palette, weights: s.weights }; }
        return { palette: await c.getPalette(k) };
    } catch (error) { return { error: error.code ?? String(error) }; }
}
// The JavaScript side: readHeader (through new Clustering) first, as a 5.0 cut would, then the port.
function ported(bytes, k, weights) {
    try { new Clustering(bytes); } catch (error) { return { error: error.code ?? String(error) }; }
    // 4.x refuses weights from a v2 clustering before cutting (needsWeights in src/index.js); a 5.0 cut would keep that check.
    if (weights && bytes[1] === 2) return { error: 'unsupported-version' };
    const r = cut(bytes, k, { weights });
    return r ?? { error: 'invalid-clustering' };
}
const agree = (a, b) => (a.error || b.error) ? a.error === b.error
    : same(a.palette, b.palette) && (!a.weights || same(a.weights, b.weights));

// 1. Large k on kodim14.
{
    const image = (await getImageRgba(await ensureImage(KODAK_IMAGES[13]))).rgba;
    const clustering = await buildClustering(image);
    const { maxColors } = await clustering.getClusteringInfo();
    const ks = new Set([maxColors - 1, maxColors, maxColors + 5000]);
    for (let k = 50000; k <= maxColors; k += 7) ks.add(k);
    for (const centre of [50271, 53363, 54469]) for (let k = centre - 15; k <= centre + 15; k++) ks.add(k);
    let mismatches = 0;
    for (const k of ks) if (!agree(await shipped(clustering, k, true), ported(clustering, k, true))) mismatches++;
    const t = performance.now(); cut(clustering, maxColors, { weights: true }); const js = performance.now() - t;
    const u = performance.now(); await clustering.getSwatches(maxColors); const wasm = performance.now() - u;
    console.log(`1. kodim14 large k: ${maxColors} colours, ${ks.size} cuts from k = 50,000 (every 7th, all k within 15 of 50,271, 53,363 and 54,469, and the ends), ${mismatches} mismatches; full cut js ${js.toFixed(1)} ms, wasm ${wasm.toFixed(1)} ms`);
}

// 2. Every bit flipped, checksum zeroed.
{
    const original = fixture('v3.bin');
    const { maxColors } = await new Clustering(original.slice()).getClusteringInfo();
    const ks = [1, 2, 3, 8, 64, maxColors];
    let cases = 0, mismatches = 0, rejectedBoth = 0, acceptedBoth = 0;
    const examples = [];
    for (let bit = 0; bit < original.length * 8; bit++) {
        const bytes = original.slice();
        bytes[bit >> 3] ^= 1 << (bit & 7);
        if (bytes.length > 20) bytes.fill(0, 17, 21);   // checksum off, so the records reach the cut
        for (const k of ks) for (const weights of [false, true]) {
            cases++;
            const a = await shipped(bytes.slice(), k, weights), b = ported(bytes.slice(), k, weights);
            if (!agree(a, b)) { mismatches++; if (examples.length < 5) examples.push(`bit ${bit} k ${k} weights ${weights}: wasm ${a.error ?? 'ok'}, js ${b.error ?? 'ok'}`); }
            else if (a.error) rejectedBoth++; else acceptedBoth++;
        }
    }
    console.log(`2. bit flips on v3.bin (${original.length * 8} bits x ${ks.length} k x palette/swatches): ${cases} cases, ${mismatches} mismatches; both rejected ${rejectedBoth}, both accepted with equal results ${acceptedBoth}`);
    for (const e of examples) console.log(`   ${e}`);
}

// 3. Version 2.
{
    const bytes = fixture('v2.bin');
    const maxColors = (bytes.length - 7) / 9 + 1;   // v2 has no info; one more colour than merges
    let mismatches = 0;
    for (let k = 1; k <= maxColors + 2; k++) if (!agree(await shipped(bytes.slice(), k, false), ported(bytes.slice(), k, false))) mismatches++;
    const swatches = agree(await shipped(bytes.slice(), 8, true), ported(bytes.slice(), 8, true));
    console.log(`3. v2.bin: ${maxColors} colours, every k from 1 to ${maxColors + 2}: ${mismatches} palette mismatches; swatches (no weights in v2) handled alike: ${swatches}`);
}
