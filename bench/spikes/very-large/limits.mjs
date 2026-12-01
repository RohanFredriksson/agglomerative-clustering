// Where clustering fails today, one clustering per process (each can need several GB).
//   node bench/spikes/very-large/limits.mjs <mosaic|shifted|alpha> <width> <height> [p6|oklab]
import { loadTiles, makeImage, dist, rss, colours } from './lib.mjs';

const [kind, w, h, opt] = process.argv.slice(2);
const width = Number(w), height = Number(h);
await loadTiles();
const l = await dist();
const label = `${kind} ${width}x${height} (${(width * height / 1e6).toFixed(0)} MP, ${(width * height * 4 / 2 ** 30).toFixed(2)} GiB)${opt ? ' ' + opt : ''}`;
let image;
try {image = makeImage(kind, width, height);} catch (e) {console.log(`${label}: JS could not allocate the image: ${e.message}`); process.exit(0);}
const t = performance.now();
try {
    const c = await l.buildClustering(image, opt === 'p6' ? { precision: 6 } : opt === 'oklab' ? { colorSpace: 'oklab' } : {});
    console.log(`${label}: ok, ${colours(c)} colours, ${((performance.now() - t) / 1000).toFixed(1)} s, ${rss()}`);
} catch (e) {console.log(`${label}: ${e.code ?? e.name}, after ${((performance.now() - t) / 1000).toFixed(1)} s: ${String(e.message).slice(0, 140)}`);}
