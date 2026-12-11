import { describe, it, expect, afterAll } from 'vitest';
import * as ac from '../dist/index.mjs';
import * as shared from '../dist/worker.mjs';
import { createWorker } from '../dist/worker.mjs';

// The worker entry checks a call's k, palette and options before it posts anything, with the main entry's own checks, in the
// same order: so for every wrong value the two give the same error, whatever kind of value it is (a function, a Symbol or a
// Proxy cannot be cloned, so a worker that posted first said "cannot be sent" instead), and a call that is refused leaves
// the caller's buffer and an already aborted signal alone.

const pixels = () => ({ data: new Uint8Array(16 * 4).map((_, i) => (i * 37) % 256), format: 'rgba', width: 4, height: 4 });
const image = pixels();

const plain = createWorker();
const moving = createWorker({ transfer: true });
afterAll(async () => { await plain.terminate(); await moving.terminate(); await shared.terminate(); });

const main = await ac.buildClustering(image);
const palette = await ac.buildPalette(image, 3);

const caught = async (call) => {
    try { await call(); } catch (error) { return { name: error.name, message: error.message, code: error.code, argument: error.argument }; }
    return 'resolved';
};

const fn = () => 1;
const proxy = new Proxy(() => 1, {});
const aborted = () => AbortSignal.abort();
const onprogress = { onprogress() {} };

// What each wrong value is put in place of: the options object, one option's value, k, a palette.
const asOptions = [
    ['a function', fn], ['a Symbol', Symbol('o')], ['a Proxy of a function', proxy],
    ['colorSpace a function', { colorSpace: fn }], ['colorSpace a Symbol', { colorSpace: Symbol('c') }],
    ['precision a Proxy', { precision: proxy }], ['alpha a function', { alpha: fn }],
    ['dither a function', { dither: fn }], ['dither a Symbol', { dither: Symbol('d') }], ['dither.method a function', { dither: { method: fn } }],
    ['width a Symbol (an option 5.0 removed)', { width: Symbol('w') }], ['an unknown option and a function', { bogus: 1, other: fn }],
    ['a near miss', onprogress], ['transparent a function', { transparent: fn }],
];
const asK = [['a function', fn], ['a Symbol', Symbol('k')], ['a Proxy of a function', proxy], ['an object', {}], ['zero', 0]];
const asPalette = [
    ['a function', fn], ['a Symbol', Symbol('p')], ['a Proxy of a function', proxy], ['an array holding a function', [fn, 1, 2]],
    ['an array holding a Symbol', [Symbol('x'), 1, 2]], ['null', null], ['a class', class Palette {}],
];

// Every call that takes the thing, as [label, the main entry's call, the worker's call] over {k, palette, options}.
const functionTargets = (w) => [
    ['buildClustering', (a) => ac.buildClustering(pixels(), a.options), (a) => w.buildClustering(pixels(), a.options), ['options']],
    ['buildPalette', (a) => ac.buildPalette(pixels(), a.k, a.options), (a) => w.buildPalette(pixels(), a.k, a.options), ['k', 'options']],
    ['quantize', (a) => ac.quantize(pixels(), a.k, a.options), (a) => w.quantize(pixels(), a.k, a.options), ['k', 'options']],
    ['quantizeToIndices', (a) => ac.quantizeToIndices(pixels(), a.k, a.options), (a) => w.quantizeToIndices(pixels(), a.k, a.options), ['k', 'options']],
    ['quantize with a palette', (a) => ac.quantize(pixels(), a.palette, a.options), (a) => w.quantize(pixels(), a.palette, a.options), ['palette', 'options']],
    ['quantizeToIndices with a palette', (a) => ac.quantizeToIndices(pixels(), a.palette, a.options), (a) => w.quantizeToIndices(pixels(), a.palette, a.options), ['palette', 'options']],
    ['chooseFrom', (a) => ac.chooseFrom(main, a.palette, a.k, a.options), (a) => w.chooseFrom(main, a.palette, a.k, a.options), ['palette', 'k', 'options']],
];

const defaults = { k: 2, palette: palette.bytes, options: undefined };

const surfaces = [
    ['the shared worker', () => functionTargets(shared)],
    ['createWorker()', () => functionTargets(plain)],
    ['createWorker({ transfer: true })', () => functionTargets(moving)],
];

describe('the worker entry reports a wrong argument as the main entry does', () => {
    for (const [surface, targets] of surfaces) {
        describe(surface, () => {
            for (const [role, values] of [['options', asOptions], ['k', asK], ['palette', asPalette]]) {
                it(`gives the main entry's error for a wrong ${role}`, async () => {
                    const failures = [];
                    for (const [label, mainCall, workerCall, takes] of targets()) {
                        if (!takes.includes(role)) { continue; }
                        for (const [what, value] of values) {
                            const args = { ...defaults, [role]: value };
                            const expected = await caught(() => mainCall(args));
                            const got = await caught(() => workerCall(args));
                            try { expect(expected, `${label}, ${role} ${what}: the main entry accepts it`).not.toBe('resolved'); expect(got, `${label}, ${role} ${what}`).toEqual(expected); } catch (error) { failures.push(error.message); }
                        }
                    }
                    expect(failures).toEqual([]);
                });
            }

            it('reports a wrong option before an aborted signal', async () => {
                const failures = [];
                for (const [label, mainCall, workerCall, takes] of targets()) {
                    if (!takes.includes('options')) { continue; }
                    for (const options of [{ signal: aborted(), colorSpace: 'x' }, { signal: aborted(), bogus: 1 }, { signal: aborted(), dither: fn }]) {
                        const expected = await caught(() => mainCall({ ...defaults, options }));
                        const got = await caught(() => workerCall({ ...defaults, options }));
                        try {
                            expect(expected).toMatchObject({ code: 'invalid-argument' });
                            expect(got, label).toEqual(expected);
                        } catch (error) { failures.push(error.message); }
                    }
                }
                expect(failures).toEqual([]);
            });

            it('reports a wrong palette or k before an aborted signal', async () => {
                const failures = [];
                for (const [label, mainCall, workerCall, takes] of targets()) {
                    for (const role of ['k', 'palette']) {
                        if (!takes.includes(role)) { continue; }
                        const args = { ...defaults, [role]: role === 'k' ? 'two' : [1, 2], options: { signal: aborted() } };
                        const expected = await caught(() => mainCall(args));
                        const got = await caught(() => workerCall(args));
                        try {
                            expect(expected).toMatchObject({ code: 'invalid-argument', argument: role });
                            expect(got, `${label} ${role}`).toEqual(expected);
                        } catch (error) { failures.push(error.message); }
                    }
                }
                expect(failures).toEqual([]);
            });
        });
    }
});

describe('a cold worker (its first call, made before it has started)', () => {
    it.each(asOptions.slice(0, 5))('gives the main entry\'s error for options: %s', async (_, value) => {
        const calls = [
            [(api) => api.buildPalette(pixels(), 2, value), (cold) => cold.buildPalette(pixels(), 2, value)],
            [(api) => api.quantize(pixels(), 2, value), (cold) => cold.quantize(pixels(), 2, value)],
            [(api) => api.buildClustering(pixels(), value), (cold) => cold.buildClustering(pixels(), value)],
        ];
        for (const [mainCall, coldCall] of calls) {
            const cold = createWorker();
            try {
                const expected = await caught(() => mainCall(ac));
                expect(expected).not.toBe('resolved');
                expect(await caught(() => coldCall(cold))).toEqual(expected);
            } finally { await cold.terminate(); }
        }
    });

    it('gives the main entry\'s error for a quantize call with a bad option', async () => {
        const cold = createWorker();
        try {
            const expected = await caught(() => ac.quantize(pixels(), 2, { colorSpace: 'x' }));
            expect(expected).toMatchObject({ code: 'invalid-argument', argument: 'options.colorSpace' });
            expect(await caught(() => cold.quantize(pixels(), 2, { colorSpace: 'x' }))).toEqual(expected);
        } finally { await cold.terminate(); }
    });
});

describe('a palette with no colours, with an aborted signal', () => {
    // An empty palette is an error only when the image has visible pixels to map, so the abort wins when it has none.
    const empty = new Uint8Array(0);
    const optionsFor = (indexed) => indexed ? [{ signal: aborted() }, { signal: aborted(), transparent: 128 }] : [{ signal: aborted() }];
    it('is the main entry\'s error when the image has visible pixels, and the abort when it has none', async () => {
        for (const method of ['quantize', 'quantizeToIndices']) {
            for (const [name, image] of [['visible', pixels], ['clear', () => ({ ...pixels(), data: new Uint8Array(64) })]]) {
                for (const o of optionsFor(method === 'quantizeToIndices')) {
                    const expected = await caught(() => ac[method](image(), empty, o));
                    const got = await caught(() => plain[method](image(), empty, o));
                    expect(got, `${method} ${name}`).toEqual(expected);
                    expect(expected.code === 'invalid-argument', `${method} ${name}`).toBe(name === 'visible');
                }
            }
        }
    });
});

describe('createWorker({ transfer: true })', () => {
    it('keeps the caller\'s buffer when the call is refused', async () => {
        const mover = createWorker({ transfer: true });
        try {
            const tries = [
                (image) => mover.buildPalette(image, 0),
                (image) => mover.buildPalette(image, 2, { colorSpace: fn }),
                (image) => mover.quantize(image, 2, { bogus: 1 }),
                (image) => mover.quantize(image, null),
                (image) => mover.buildClustering(image, { colorSpace: 'x' }),
                (image) => mover.quantizeToIndices(image, Symbol('k')),
            ];
            // before the worker has started, and after it has
            for (const round of [0, 1]) {
                for (const attempt of tries) {
                    const sent = pixels();
                    const length = sent.data.length;
                    await expect(attempt(sent)).rejects.toMatchObject({ code: 'invalid-argument' });
                    expect(sent.data.length, `round ${round}`).toBe(length);
                }
                await mover.init();
            }
            // a good call still moves the buffer
            const good = pixels();
            await mover.buildPalette(good, 2);
            expect(good.data.length).toBe(0);
        } finally { await mover.terminate(); }
    });
});

describe('a width option, which 5.0 removed', () => {
    // Found by the beta.3 round of 4.0: a Symbol as options.width was put into the message text, which throws a TypeError
    // (no code). It is an unknown option now, and the message must still be made for any value.
    it.each([['a Symbol', Symbol('w')], ['a function', () => 2], ['a string', '2']])('is a coded error, in the main entry and the worker: %s', async (_, width) => {
        const calls = [
            (api) => api.quantize(pixels(), 2, { width }),
            (api) => api.quantizeToIndices(pixels(), 2, { width }),
            (api) => api.quantize(pixels(), palette, { width }),
            (api) => api.quantizeToIndices(pixels(), palette, { width }),
            (api) => api.buildPalette(pixels(), 2, { width }),
        ];
        for (const call of calls) {
            const expected = await caught(() => call(ac));
            expect(expected).toMatchObject({ name: 'Error', code: 'invalid-argument', argument: 'options.width' });
            expect(await caught(() => call(plain))).toEqual(expected);
        }
    });
});

// A `dither` the function doesn't take is an unknown option: the main entry says so without reading the object, so a getter
// that throws or a revoked Proxy there gives the same error in the worker, not the caller's own error or a TypeError.
describe('a dither option on a function that takes none', () => {
    const revoked = (() => { const made = Proxy.revocable({}, {}); made.revoke(); return made.proxy; })();
    const thrower = () => ({ get strength() { throw new Error('dither getter'); } });
    const kinds = {
        'a getter that throws': thrower,
        'a revoked Proxy': () => revoked,
        'a plain object': () => ({ strength: 0.5 }),
        'true': () => true,
    };
    for (const [name, make] of Object.entries(kinds)) {
        it(`gives the main entry's error for ${name}, whatever the function`, async () => {
            const calls = [
                [() => ac.buildClustering(pixels(), { dither: make() }), () => plain.buildClustering(pixels(), { dither: make() }), () => shared.buildClustering(pixels(), { dither: make() })],
                [() => ac.buildPalette(pixels(), 2, { dither: make() }), () => plain.buildPalette(pixels(), 2, { dither: make() }), () => shared.buildPalette(pixels(), 2, { dither: make() })],
                [() => ac.chooseFrom(main, palette, 2, { dither: make() }), () => plain.chooseFrom(main, palette, 2, { dither: make() }), () => shared.chooseFrom(main, palette, 2, { dither: make() })],
            ];
            for (const [viaMain, viaWorker, viaOther] of calls) {
                const expected = await caught(viaMain);
                expect(expected, name).toMatchObject({ code: 'invalid-argument', argument: 'options.dither' });
                expect(await caught(viaWorker), name).toEqual(expected);
                expect(await caught(viaOther), name).toEqual(expected);
            }
        });
    }
});
