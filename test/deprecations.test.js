// What 5.0 removes is struck through in editors (4.5.0): runs TypeScript's language service, as an editor does, over
// test/types/deprecations.mts against the built declarations, and checks that exactly the lines marked `// deprecated`
// get a deprecation report. Tags on options aren't reported where a call writes them, so call shapes 5.0 rejects are
// marked with deprecated overloads; this test is what shows that they work.
import { describe, it, expect } from 'vitest';
import ts from 'typescript';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const directory = fileURLToPath(new URL('./types/', import.meta.url));
const fixture = join(directory, 'deprecations.mts');
const config = ts.parseJsonConfigFileContent(ts.readConfigFile(join(directory, 'tsconfig.nodenext.json'), ts.sys.readFile).config, ts.sys, directory);

const service = ts.createLanguageService({
    getScriptFileNames: () => [fixture],
    getScriptVersion: () => '1',
    getScriptSnapshot: (file) => (ts.sys.fileExists(file) ? ts.ScriptSnapshot.fromString(ts.sys.readFile(file)) : undefined),
    getCurrentDirectory: () => dirname(directory),
    getCompilationSettings: () => config.options,
    getDefaultLibFileName: ts.getDefaultLibFilePath,
    fileExists: ts.sys.fileExists,
    readFile: ts.sys.readFile,
    readDirectory: ts.sys.readDirectory,
    directoryExists: ts.sys.directoryExists,
    getDirectories: ts.sys.getDirectories,
});

describe('deprecations', () => {

    it('strike through exactly the calls, names and fields 5.0 removes', () => {
        const source = readFileSync(fixture, 'utf8');
        const lines = source.split('\n');
        const lineOf = (position) => source.slice(0, position).split('\n').length - 1;
        // 6385: a deprecated name; 6387: a call that resolves to a deprecated signature.
        const reported = new Set(service.getSuggestionDiagnostics(fixture).filter((d) => d.code === 6385 || d.code === 6387).map((d) => lineOf(d.start)));
        const wrong = [];
        lines.forEach((line, index) => {
            const mark = /\/\/ (deprecated|clean)$/.exec(line)?.[1];
            if (mark === 'deprecated' && !reported.has(index)) {wrong.push(`not reported: ${line.trim()}`);}
            if (mark === 'clean' && reported.has(index)) {wrong.push(`reported: ${line.trim()}`);}
        });
        expect(lines.filter((line) => /\/\/ deprecated$/.test(line)).length).toBeGreaterThanOrEqual(30);
        expect(wrong).toEqual([]);
        expect(service.getSemanticDiagnostics(fixture).map((d) => ts.flattenDiagnosticMessageText(d.messageText, '\n'))).toEqual([]);
    });
});
