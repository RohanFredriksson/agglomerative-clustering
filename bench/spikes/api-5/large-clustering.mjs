// What a clustering of about a million colours (1024×1024 noise, 21 MB) costs to check, copy and cut: 4.x's
// new Clustering (header and checksum), a copy of its bytes, the spike's JavaScript cut and the WebAssembly cut. Median of 7 (5).
// node bench/spikes/api-5/large-clustering.mjs (after npm run build)
import { buildClustering, Clustering } from '../../../dist/index.mjs';
import { cut } from './cut.mjs';
const w = 1024, h = 1024, data = new Uint8Array(w * h * 4);
for (let o = 0; o < data.length; o += 65536) crypto.getRandomValues(data.subarray(o, o + 65536)); for (let i = 3; i < data.length; i += 4) data[i] = 255;
const c = await buildClustering({ data, format: 'rgba', width: w, height: h }, {});
const bytes = new Uint8Array(c);
console.log('colours', (await c.getClusteringInfo()).maxColors, 'bytes', bytes.length);
const t = (f) => { const r = []; for (let i = 0; i < 7; i++) { const s = performance.now(); f(); r.push(performance.now() - s); } return r.sort((a, b) => a - b)[3].toFixed(1); };
console.log('new Clustering (4.x: checksum + header), ms', t(() => new Clustering(bytes.slice())));
console.log('slice copy (what a copying .bytes costs), ms', t(() => bytes.slice()));
console.log('JS cut at k=maxColors (a full replay), ms', t(() => cut(bytes, 1e9)));
console.log('JS cut at k=16, ms', t(() => cut(bytes, 16)));
const ts = async (f) => { const r = []; for (let i = 0; i < 5; i++) { const s = performance.now(); await f(); r.push(performance.now() - s); } return r.sort((a, b) => a - b)[2].toFixed(1); };
console.log('WASM getPalette at k=maxColors, ms', await ts(() => c.getPalette(1e9)));
console.log('WASM getPalette at k=65536, ms', await ts(() => c.getPalette(65536)));
console.log('JS cut at k=65536, ms', t(() => cut(bytes, 65536)));
console.log('JS cut at k=256, ms', t(() => cut(bytes, 256)));
