// Release check for 4.4.0's adaptive clock stride (code review): the longest slice of a sliced clustering on the
// images where slices ran longest in 3.6.0 (4 MP of noise) and on a 12 MP gradient with noise, before and after.
// A slice is the longest gap in a setImmediate chain running beside the call (onProgress reports only when the
// progress changes, so its gaps can span several slices).
//   node bench/spikes/api-5/longest-slice.mjs > bench/spikes/api-5/results-longest-slice.txt   (needs build/dist-before)
const builds = { before: '../../../build/dist-before/index.mjs', after: '../../../dist/index.mjs' };
const noise = (width, height) => {
    const data = new Uint8Array(width * height * 4);
    for (let i = 0; i < data.length; i += 65536) {crypto.getRandomValues(data.subarray(i, i + 65536));}
    for (let i = 3; i < data.length; i += 4) {data[i] = 255;}
    return { data, format: 'rgba', width, height };
};
const gradient = (width, height) => {
    const data = new Uint8Array(width * height * 4);
    let s = 7;
    for (let y = 0, i = 0; y < height; y++) for (let x = 0; x < width; x++, i += 4) {
        s = (s * 1103515245 + 12345) >>> 0;
        data[i] = (x * 255 / width + (s & 15)) & 255; data[i + 1] = (y * 255 / height + ((s >>> 4) & 15)) & 255;
        data[i + 2] = ((x + y) * 128 / width + ((s >>> 8) & 15)) & 255; data[i + 3] = 255;
    }
    return { data, format: 'rgba', width, height };
};
const images = [['4 MP noise', noise(2048, 2048)], ['4 MP noise, precision 6', noise(2048, 2048), { precision: 6 }], ['12 MP gradient + noise', gradient(4000, 3000)]];
console.log(`node ${process.version}, ${new Date().toISOString().slice(0, 10)}; longest slice (and how many slices passed 20 ms) and total, 3 runs each, ms`);
for (const [name, image, extra] of images) {
    for (const [label, path] of Object.entries(builds)) {
        const ac = await import(path);
        const longest = [], totals = [];
        for (let run = 0; run < 3; run++) {
            // A setImmediate chain beside the call runs once between slices, so its longest gap is the longest slice.
            let last = performance.now(), worst = 0, over = 0, going = true;
            const tick = () => {const now = performance.now(); worst = Math.max(worst, now - last); over += now - last > 20; last = now; if (going) {setImmediate(tick);}};
            const t0 = performance.now();
            setImmediate(tick);
            await ac.buildClustering(image, { ...extra, onProgress: () => {} });
            going = false;
            longest.push(`${worst.toFixed(1)} (${over} > 20)`); totals.push(performance.now() - t0);
        }
        console.log(`${name.padEnd(26)} ${label.padEnd(6)} longest ${longest.join(' / ').padEnd(44)} total ${totals.map((v) => v.toFixed(0)).join(' / ')}`);
    }
}
