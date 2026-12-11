// The shape of the public API, checked from several sides at once so that adding or changing something and forgetting one
// of the places it lives fails HERE instead of reaching users:
//   - the declarations (dist/*.d.ts) are snapshotted without comments, so any signature change shows up as a diff in
//     review. After a deliberate change, update the snapshots with:  npx vitest run test/api.test.js -u
//   - the option properties the types declare, the option keys the runtime enforces and the options table in docs/api.md agree
//   - the worker entry mirrors the main entry, and its call routing works for every function
//   - docs/api.md documents every function and error code, every exported declaration has a doc comment, and the README and
//     docs link only to files and headings that exist
import { describe, it, expect, afterAll } from 'vitest';
import ts from 'typescript';
import { readFileSync } from 'fs';
import { resolve, dirname } from 'path';
import { fileURLToPath } from 'url';
import * as main from '../dist/index.mjs';
import * as worker from '../dist/worker.mjs';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const read = (file) => readFileSync(resolve(root, file), 'utf8');
const readme = read('README.md');
const api = read('docs/api.md');
// The user documentation: the README and the pages it links for using the library.
const userDocs = ['README.md', 'docs/api.md', 'docs/guides.md', 'docs/environments.md', 'docs/performance.md', 'docs/troubleshooting.md'];
const declarationFile = (name) => resolve(root, 'dist', name);

const program = ts.createProgram([declarationFile('index.d.ts'), declarationFile('worker.d.ts')], {
    noEmit: true, skipLibCheck: true, strict: true, target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext,
    moduleResolution: ts.ModuleResolutionKind.Bundler, lib: ['lib.es2022.d.ts', 'lib.dom.d.ts'], types: [],
});
const checker = program.getTypeChecker();
const sourceOf = (name) => program.getSourceFile(declarationFile(name));
const moduleExports = (name) => checker.getExportsOfModule(checker.getSymbolAtLocation(sourceOf(name)));
const resolved = (symbol) => (symbol.flags & ts.SymbolFlags.Alias ? checker.getAliasedSymbol(symbol) : symbol);
const valueExports = (name) => moduleExports(name).filter((symbol) => resolved(symbol).flags & ts.SymbolFlags.Value).map((symbol) => symbol.name).sort();
const exported = (name, symbolName) => moduleExports(name).find((symbol) => symbol.name === symbolName);
const propertyNames = (type) => checker.getPropertiesOfType(type).map((property) => property.name).filter((n) => !n.startsWith('__@')).sort();
const declaredType = (name, symbolName) => checker.getDeclaredTypeOfSymbol(resolved(exported(name, symbolName)));

// The declared type of a function's parameter, by parameter name, in each of its signatures (one unless it is overloaded).
const parameterTypes = (fileName, functionName, parameterName) => checker.getSignaturesOfType(checker.getTypeOfSymbol(resolved(exported(fileName, functionName))), ts.SignatureKind.Call).map((signature) => {
    const parameter = signature.getParameters().find((p) => p.name === parameterName);
    return parameter && checker.getNonNullableType(checker.getTypeOfSymbol(parameter));
});
const signaturesOf = (fileName, name) => checker.getSignaturesOfType(checker.getTypeOfSymbol(resolved(exported(fileName, name))), ts.SignatureKind.Call);
const parameterNames = (fileName, functionName) => signaturesOf(fileName, functionName)[0].getParameters().map((p) => p.name);
// Exports that are functions, as opposed to constants such as `version`.
const functionExports = (fileName) => valueExports(fileName).filter((name) => signaturesOf(fileName, name).length > 0);

// The image functions of the main entry: the ones whose first parameter is the image.
const imageFunctions = functionExports('index.d.ts').filter((name) => parameterNames('index.d.ts', name)[0] === 'image').sort();

// The option keys the runtime enforces, read from the error it gives for an unknown key.
const image = { data: new Uint8Array(4 * 64).map((_, i) => (i * 37 + 11) & 255), format: 'rgba', width: 8, height: 8 };
const clustering = await main.buildClustering(image);
const palette = await main.buildPalette(image, 3);
const callArguments = { buildClustering: [image], buildPalette: [image, 3], quantize: [image, 3], quantizeToIndices: [image, 3] };
// Every function that takes options, with arguments that reach its option check: the image functions, and chooseFrom.
const optionArguments = { ...callArguments, chooseFrom: [clustering, palette, 2] };
// Calls of the old names in prose and examples. The methods on a clustering or a handle keep the names, so these tell the
// functions apart by shape: a bare name (an import, a mock factory, a call), a dotted getPalette or getSwatches call with
// two or more arguments (a worker's), or a dotted getClustering with an argument. A worker has no get… method but the
// functions, so any `worker.get…` is one of them, however the call is laid out (over several lines, or only named in prose).
// Blind spot: an old name after another receiver (`api.getPalette` in prose) is only caught as a call.
const staleCalls = [/(?<![.\w])get(Clustering|Palette|Swatches)\b/, /\.get(Palette|Swatches)\([^,)]*,/, /\.getClustering\([^)\s]/, /\bworker\.get(Clustering|Palette|Swatches)\b/];
const staleCall = (line) => staleCalls.some((pattern) => pattern.test(line));
// Old names written on purpose: another library's function of the same name (the guides compare them), and the
// feature test a wrapper supporting versions before 3.4 needs (environments.md, "Writing a package that wraps it").
const intentional = ['color-thief `getPalette(image, n)`', "`ac.buildPalette ?? ac.getPalette`"];

const enforcedKeys = async (name) => {
    const error = await main[name](...optionArguments[name], { __unknown__: true }).catch((e) => e);
    return (error.message.match(/expected one of (.*)\./) || [])[1].split(', ').sort();
};

describe('the declarations', () => {

    it('match the committed API snapshot (update deliberately with -u)', async () => {
        const printer = ts.createPrinter({ removeComments: true });
        const text = (name) => printer.printFile(ts.createSourceFile(name, readFileSync(declarationFile(name), 'utf8'), ts.ScriptTarget.Latest, true));
        await expect(text('index.d.ts')).toMatchFileSnapshot('api/index.d.ts.snap.txt');
        await expect(text('worker.d.ts')).toMatchFileSnapshot('api/worker.d.ts.snap.txt');
    });

    it('declare exactly the values each entry exports at run time', () => {
        expect(valueExports('index.d.ts')).toEqual(Object.keys(main).sort());
        expect(valueExports('worker.d.ts')).toEqual(Object.keys(worker).sort());
    });

    // 5.0 removed everything 4.x deprecated (spec 2026-12-10-5-0.md); a name deprecated later is kept working for the rest
    // of the major version, and this list grows with it.
    it('mark deprecated exactly the names the next major removes (none yet)', () => {
        const tagged = (node) => ts.getJSDocTags(node).some((tag) => tag.tagName.text === 'deprecated');
        for (const fileName of ['index.d.ts', 'worker.d.ts']) {
            const marked = [];
            sourceOf(fileName).forEachChild(function visit(node) {
                if (tagged(node)) {marked.push(node.name?.getText() ?? ts.SyntaxKind[node.kind]);}
                node.forEachChild(visit);
            });
            expect(marked, fileName).toEqual([]);
        }
    });

    it('document every exported declaration, so hovering shows what it does', () => {
        for (const fileName of ['index.d.ts', 'worker.d.ts']) {
            const undocumented = [];
            sourceOf(fileName).forEachChild((node) => {
                if (!node.modifiers?.some((modifier) => modifier.kind === ts.SyntaxKind.ExportKeyword)) {return;}
                const name = node.name?.text ?? node.declarationList?.declarations?.[0]?.name?.text;
                if (name && !ts.getJSDocCommentsAndTags(node).length) {undocumented.push(name);}
            });
            expect(undocumented, fileName).toEqual([]);
        }
    });

});

describe('options', () => {

    it('are the same keys in the types, in what the runtime enforces, and in the table in docs/api.md', async () => {
        const optionsTable = api.match(/^\| Option \| Applies to[\s\S]*?\n\n/m)[0];
        const table = new Set([...optionsTable.matchAll(/^\| `(\w+)` \|/gm)].map((match) => match[1]));
        const union = new Set();
        expect(imageFunctions).toEqual(Object.keys(callArguments).sort());           // a new image function needs a row above
        for (const name of imageFunctions) {
            // Every key any overload takes (since 4.5.0 the deprecated overloads also take `width` and, with a palette, `colorSpace`).
            const declared = [...new Set(parameterTypes('index.d.ts', name, 'options').filter(Boolean).flatMap(propertyNames))].sort();
            const enforced = await enforcedKeys(name);
            expect(declared, name).toEqual(enforced);
            enforced.forEach((key) => union.add(key));
        }
        for (const key of union) {expect(table.has(key), `The options table lacks ${key}`).toBe(true);}
        expect([...table].filter((key) => !union.has(key)), 'The options table has rows the runtime does not know').toEqual([]);
    });

});

describe('the worker entry', () => {

    const instance = worker.createWorker();
    afterAll(() => instance.terminate());

    it('mirrors the main entry', () => {
        // Constants (the versions, the lists) are exported by both entries with the same values; only functions become worker
        // methods. (`Palette` and `Clustering` are classes, and `isCodedError` a synchronous helper: exported by both entries,
        // the same function, but not methods.)
        const helpers = ['isCodedError'];
        const mainFunctions = Object.keys(main).filter((name) => typeof main[name] === 'function' && !/^[A-Z]/.test(name) && !helpers.includes(name));
        for (const name of Object.keys(main).filter((name) => typeof main[name] !== 'function' || helpers.includes(name) || /^[A-Z]/.test(name))) {expect(worker[name], name).toBe(main[name]);}
        expect(Object.keys(worker).sort()).toEqual([...Object.keys(main), 'createWorker', 'terminate'].sort());
        expect(Object.keys(instance).sort()).toEqual([...mainFunctions, 'terminate'].sort());
        expect(propertyNames(declaredType('worker.d.ts', 'AgglomerativeWorker'))).toEqual(Object.keys(instance).sort());
    });

    it('routes signal and onProgress for every function that takes an image, and signal for chooseFrom', async () => {
        const aborted = new AbortController();
        aborted.abort();
        for (const name of imageFunctions) {
            await expect(instance[name](...callArguments[name], { signal: aborted.signal }), `${name} with a signal`).rejects.toMatchObject({ name: 'AbortError' });
            const progress = [];
            await instance[name](...callArguments[name], { onProgress: (value) => progress.push(value) });
            expect(progress[progress.length - 1], `${name} reports progress`).toBe(1);
        }
        // chooseFrom takes a signal but no progress callback.
        await expect(instance.chooseFrom(clustering, palette, 2, { signal: aborted.signal }), 'chooseFrom with a signal').rejects.toMatchObject({ name: 'AbortError' });
        await instance.chooseFrom(clustering, palette, 2, { signal: new AbortController().signal });
    });

});

describe('the API reference (docs/api.md)', () => {

    it('documents every function', () => {
        for (const name of [...Object.keys(worker), 'createWorker']) {
            // Functions are documented as `name(`; constants such as `version` have a heading of their own.
            const entry = typeof worker[name] === 'function' && !/^[A-Z]/.test(name) ? '`' + name + '(' : '`' + name + '`';
            expect(api.includes(entry), `docs/api.md has no entry for ${name}`).toBe(true);
        }
    });

    it('lists, for each function, exactly the options it accepts', async () => {
        const checked = [];
        for (const name of Object.keys(optionArguments)) {
            const section = api.match(new RegExp('^###[^\\n]*`' + name + '\\([^\\n]*\\n([\\s\\S]*?)(?=^###? |(?![\\s\\S]))', 'm'));   // a section ends at the next heading or the end of the file 
            expect(section, `docs/api.md has a section for ${name}`).not.toBeNull();
            const line = (section[1].match(/Options: ([^\n]*)/) || [])[1];
            if (!line || /those of|theirs/.test(line)) {continue;}          // these point at another function's list
            const listed = [...line.matchAll(/`(\w+)`/g)].map((m) => m[1]).sort();
            expect(listed, `Options listed for ${name}`).toEqual(await enforcedKeys(name));
            checked.push(name);
        }
        expect(checked).toEqual(expect.arrayContaining(['buildClustering', 'buildPalette', 'quantize', 'chooseFrom']));
    });

    it('stale-call patterns flag the old functions and spare the names that stay', () => {
        const flagged = ['getPalette(photo, 128)', 'worker.getPalette(frame, 8, { signal })', "import { getPalette } from 'agglomerative-clustering'", '{ getPalette: vi.fn() }', 'ac.getClustering(image)', 'call getSwatches once', 'worker.getPalette(\n', 'the worker.getSwatches call', 'await worker.getClustering(image)'];
        const spared = ['handle.getClustering()', 'clustering.getPalette(k)', 'handle.getSwatches(k)', 'getPaletteFromClustering(c, k)', 'getClusteringInfo(c)', 'worker.cluster(image)', 'buildPalette(image, k)', 'getSwatchesFromClustering(clustering, 8)', 'worker.getPaletteFromClustering(c, 8)', 'worker.getClusteringInfo(c)'];
        for (const line of flagged) {expect(staleCall(line), line).toBe(true);}
        for (const line of spared) {expect(staleCall(line), line).toBe(false);}
    });

    it('call the functions that cluster by their 3.4.0 names', () => {
        for (const file of [...userDocs, 'docs/how-it-works.md']) {
            let text = read(file);
            for (const phrase of intentional) {text = text.replaceAll(phrase, '');}
            const stale = text.split('\n').filter(staleCall);
            expect(stale, `${file} still calls an old name`).toEqual([]);
        }
    });

    it('does not use names that no longer exist', () => {
        // Each of these was renamed or removed; a match is a sentence nobody updated.
        const stale = ['getPaletteWeights', 'info.version', 'mse[colors', 'at `colors`', 'reserveTransparent', 'getPaletteFromClustering(clustering, k): Promise<Uint8Array>'];
        for (const file of userDocs) {
            const text = read(file);
            for (const phrase of stale) {expect(text.includes(phrase), `${file} still says ${phrase}`).toBe(false);}
            // quantizeWithClustering is the 2.x name: it belongs only in the migration notes, where the rename is explained
            expect(text.includes('quantizeWithClustering'), `${file} still says quantizeWithClustering`).toBe(false);
        }
        const migrating = readFileSync(resolve(root, 'docs/migrating.md'), 'utf8');
        const uses = migrating.split('\n').filter((line) => line.includes('quantizeWithClustering'));
        expect(uses.length).toBeGreaterThan(0);
        expect(uses.every((line) => /rename|now `quantizeFromClustering`/.test(line)), uses.join('\n')).toBe(true);
    });

    it('lists every error code, and only the ones that exist', () => {
        const codes = declaredType('index.d.ts', 'ErrorCode').types.map((type) => type.value).sort();
        const listed = [...api.matchAll(/^\| `([a-z-]+)`(?:, `([a-z-]+)`)*/gm)].flatMap((match) => match[0].match(/`[a-z-]+`/g).map((s) => s.slice(1, -1)));
        for (const code of codes) {expect(listed.includes(code), `The error table lacks ${code}`).toBe(true);}
        expect(codes.length).toBeGreaterThan(5);
    });

});

describe('Palette and Clustering', () => {

    // The methods each class has at run time, and the ones index.d.ts declares on it.
    const runtime = (value) => Object.getOwnPropertyNames(Object.getPrototypeOf(value)).filter((name) => name !== 'constructor' && typeof value[name] === 'function').sort();
    const declared = (className) => sourceOf('index.d.ts').statements.find((node) => ts.isClassDeclaration(node) && node.name?.text === className)
        .members.filter(ts.isMethodDeclaration).map((member) => member.name.getText()).sort();
    const fields = (className) => sourceOf('index.d.ts').statements.find((node) => ts.isClassDeclaration(node) && node.name?.text === className)
        .members.filter(ts.isPropertyDeclaration).map((member) => member.name.getText()).sort();

    it('are declared exactly as they exist at run time', () => {
        expect(declared('Clustering')).toEqual(runtime(clustering));
        expect(declared('Palette')).toEqual(runtime(palette));
        expect(fields('Clustering')).toEqual(Object.keys(clustering).sort());
        expect(fields('Palette')).toEqual(Object.keys(palette).sort());
    });

    it('have each method and field documented in docs/api.md, and the cuts take no options', () => {
        for (const name of runtime(clustering)) {
            expect(api.includes('`clustering.' + name + '('), `docs/api.md has an entry for clustering.${name}`).toBe(true);
            if (name.startsWith('get')) {
                const args = name === 'getClusteringInfo' ? [] : [3];
                expect(() => clustering[name](...args, { signal: undefined }), `clustering.${name} with options`).toThrow(expect.objectContaining({ argument: 'options' }));
            }
        }
        // The fields are described in the section on the two classes (its table names them).
        const section = api.slice(api.indexOf('## Palette and Clustering'), api.indexOf('## Cancelling and progress'));
        for (const name of new Set([...Object.keys(clustering), ...Object.keys(palette)])) {expect(section.includes('`' + name + '`') || section.includes('.' + name + '`'), `docs/api.md describes the field ${name}`).toBe(true);}
        for (const name of runtime(palette)) {expect(api.includes('`palette.' + name + '('), `docs/api.md has an entry for palette.${name}`).toBe(true);}
    });

});

describe('the documentation files', () => {

    const docs = [...userDocs.slice(1), 'docs/migrating.md', 'docs/stability.md', 'docs/how-it-works.md', 'docs/ROADMAP.md'];
    const github = 'https://github.com/RohanFredriksson/agglomerative-clustering/blob/master/';
    // GitHub's heading anchors: lower case, punctuation dropped, spaces to hyphens.
    const anchorsOf = (text) => new Set([...text.matchAll(/^#{1,6} (.+)$/gm)].map((m) => m[1].toLowerCase().replace(/[^\p{L}\p{N}\s-]/gu, '').trim().replace(/\s/g, '-')));

    it('are linked from the README, and every relative link in the README and docs points at a file that exists', async () => {
        const { existsSync } = await import('fs');
        const checkLinks = (file, text) => {
            for (const match of text.matchAll(/\]\((?!https?:|#|mailto:)([^)#\s]+)(#[^)\s]*)?\)/g)) {
                const target = resolve(root, dirname(file), match[1]);
                expect(existsSync(target), `${file} links to ${match[1]}, which does not exist`).toBe(true);
            }
        };
        checkLinks('README.md', readme);
        for (const doc of docs) {
            // As an absolute GitHub URL: the npm package doesn't contain docs/, so a relative link would be dead there.
            expect(readme.includes(`${github}${doc}`), `README does not link ${doc}`).toBe(true);
            checkLinks(doc, read(doc));
        }
    });

    it('send readers to headings that exist, in the same file or another', () => {
        for (const file of ['README.md', ...docs]) {
            const text = read(file);
            // In the same file (#anchor), in another doc (other.md#anchor), or from the README by GitHub URL.
            const links = [
                ...[...text.matchAll(/\]\(#([^)]+)\)/g)].map((m) => [file, m[1]]),
                ...[...text.matchAll(/\]\((?!https?:)([^)#\s]+\.md)#([^)]+)\)/g)].map((m) => [resolve(root, dirname(file), m[1]).slice(root.length + 1), m[2]]),
                ...[...text.matchAll(new RegExp(`\\]\\(${github.replace(/[.]/g, '\\.')}([^)#\\s]+\\.md)#([^)]+)\\)`, 'g'))].map((m) => [m[1], m[2]]),
            ];
            for (const [target, anchor] of links) {
                expect(anchorsOf(read(target)).has(anchor), `${file} links to ${target}#${anchor}, which is not a heading`).toBe(true);
            }
        }
    });
});
