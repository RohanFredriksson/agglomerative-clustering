// Every clustering format version from 2 on must stay readable. fixtures/clusterings holds a clustering of each version,
// made by the release that introduced it, with that release's palettes (see fixtures/clusterings/make.mjs). The 1.x
// clustering is kept as a negative case: it had no header and could only be recognised by its length, which many other
// byte strings share, so 3.0 stopped reading it.
import { describe, it, expect } from 'vitest';
import { readFileSync, readdirSync } from 'fs';
import { resolve, dirname } from 'path';
import { fileURLToPath } from 'url';
import { Clustering, quantize } from '../dist/index.mjs';

// The weight of each colour in a cut, from the swatches (the weights alone used to be a function of their own).
const weightsOf = (clustering, k) => clustering.getSwatches(k).weights;

import { fixtureImage, sizes, width, height } from '../fixtures/clusterings/image.js';

const folder = resolve(dirname(fileURLToPath(import.meta.url)), '../fixtures/clusterings');
const versions = readdirSync(folder).filter((name) => /^v\d+\.bin$/.test(name)).map((name) => Number(name.slice(1, -4))).sort((a, b) => a - b);

it('has a fixture for every format version', () => {
    expect(versions).toEqual(versions.map((_, i) => i + 1));
    expect(versions.length).toBeGreaterThanOrEqual(3);
});

describe('format version 1 (1.x), which is no longer read', () => {

    const legacy = new Uint8Array(readFileSync(resolve(folder, 'v1.bin')));

    it('is rejected when read as a clustering, with a message that says what to do', async () => {
        const error = await (async () => new Clustering(legacy))().catch((e) => e);
        expect(error.code).toBe('invalid-clustering');
        expect(error.message).toContain('1.x');
        expect(error.message).toContain('cluster the image again');
    });

});

describe.each(versions.filter((version) => version >= 2))('format version %i', (version) => {

    const clustering = new Clustering(new Uint8Array(readFileSync(resolve(folder, `v${version}.bin`))));
    const { palettes, weights, mse } = JSON.parse(readFileSync(resolve(folder, `v${version}.json`), 'utf8'));

    it('gives the palettes of the release that wrote it', async () => {
        for (const k of sizes) {
            expect(Array.from(clustering.getPalette(k).bytes)).toEqual(palettes[k]);
        }
    });

    it('quantizes with it', async () => {
        const image = fixtureImage();
        const result = await quantize({ data: image, format: 'rgba', width, height }, clustering.getPalette(8));
        expect(result.data.length).toBe(image.length);
    });

    if (version >= 3) {
        it('gives the weights and error curve of the release that wrote it', async () => {
            for (const k of sizes) {expect(Array.from(await weightsOf(clustering, k))).toEqual(weights[k]);}
            expect(Array.from(clustering.getClusteringInfo().mse)).toEqual(mse);
        });
    } else {
        it('has no weights or error curve, so the functions that report them reject it', async () => {
            expect(() => weightsOf(clustering, 4)).toThrow('has no weights');
            expect(() => clustering.getClusteringInfo()).toThrow(expect.objectContaining({ code: 'unsupported-version', argument: 'clustering' }));
            expect(() => clustering.getClusteringInfo()).toThrow('has no weights');
        });
    }

    it('starts with the magic byte and its version', () => {
        const { bytes } = clustering;
        expect([bytes[0], bytes[1]]).toEqual([0xAC, version]);
        expect([4, 7]).toContain(bytes.length % 9);
        expect(clustering.formatVersion).toBe(version);
    });

});
