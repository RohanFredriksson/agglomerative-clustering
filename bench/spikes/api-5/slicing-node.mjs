// The same comparison as slicing-default.mjs, in Node through dist/: buildClustering one-shot against sliced (an unaborted signal).
//   node bench/spikes/api-5/slicing-node.mjs > bench/spikes/api-5/results-slicing-node.txt
import * as ac from '../../../dist/index.mjs';
import sharp from 'sharp';
const median = (v) => [...v].sort((a, b) => a - b)[v.length >> 1];
for (const [w, h] of [[768, 512], [1920, 1280]]) {
  const data = new Uint8Array(await sharp(new URL('../../../fixtures/images/kodim23.png', import.meta.url).pathname).resize(w, h, { fit: 'fill' }).ensureAlpha().raw().toBuffer());
  const image = { data, format: 'rgba', width: w, height: h };
  const a = [], b = [];
  for (let i = 0; i < 8; i++) {
    let t = performance.now(); await ac.buildClustering(image); a.push(performance.now() - t);
    t = performance.now(); await ac.buildClustering(image, { signal: new AbortController().signal }); b.push(performance.now() - t);
  }
  a.shift(); b.shift();
  console.log(`node ${w}x${h} buildClustering one-shot ${median(a).toFixed(1)} ms, sliced ${median(b).toFixed(1)} ms, ${(100 * (median(b) / median(a) - 1)).toFixed(1)}%`);
}
