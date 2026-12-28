import { execFileSync } from 'node:child_process';
import {
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { decodeJsStringLiteral } from '../src/biome/helpers.js';
import { PLUGIN_NAME, RULE_NAMES } from '../src/spec.js';

const ROOT = resolve(import.meta.dirname, '..');
const FIXTURES_DIR = resolve(ROOT, 'tests', 'fixtures');
const PLAYGROUND_DIR = resolve(ROOT, 'playground', 'fullstack');
const VALID_FIXTURE = resolve(FIXTURES_DIR, 'valid.ts');
const INVALID_FIXTURE = resolve(FIXTURES_DIR, 'invalid.ts');
const OXLINT_BIN = resolve(ROOT, 'node_modules', 'oxlint', 'bin', 'oxlint');
const BIOME_BIN = resolve(
  ROOT,
  'node_modules',
  '@biomejs',
  'biome',
  'bin',
  'biome',
);
const ESLINT_BIN = resolve(
  PLAYGROUND_DIR,
  'node_modules',
  'eslint',
  'bin',
  'eslint.js',
);

function offsetToLine(content: string, offset: number): number {
  let line = 1;
  for (let i = 0; i < offset && i < content.length; i++) {
    if (content.charCodeAt(i) === 10) {
      line += 1;
    }
  }
  return line;
}

function runCommand(
  scriptPath: string,
  args: string[],
  cwd: string,
): { status: number; stdout: string; stderr: string; output: string } {
  try {
    const stdout = execFileSync(process.execPath, [scriptPath, ...args], {
      cwd,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    return { status: 0, stdout, stderr: '', output: stdout };
  } catch (err) {
    const e = err as { status?: number; stdout?: string; stderr?: string };
    const stdout = e.stdout ?? '';
    const stderr = e.stderr ?? '';
    return {
      status: e.status ?? 1,
      stdout,
      stderr,
      output: `${stdout}\n${stderr}`,
    };
  }
}

function getOxlintLines(configPath: string, filePath: string): number[] {
  const res = runCommand(
    OXLINT_BIN,
    ['-c', configPath, '--format=json', filePath],
    ROOT,
  );
  const parsed = JSON.parse(res.stdout) as {
    diagnostics: Array<{
      code?: string;
      labels?: Array<{ span?: { line?: number; offset?: number } }>;
    }>;
  };
  const content = readFileSync(filePath, 'utf8');
  return parsed.diagnostics
    .filter((d) => d.code?.includes(PLUGIN_NAME))
    .map((d) => {
      const span = d.labels?.[0]?.span;
      if (typeof span?.line === 'number') return span.line;
      if (typeof span?.offset === 'number')
        return offsetToLine(content, span.offset);
      return -1;
    })
    .sort((a, b) => a - b);
}

function getBiomeLines(configPath: string, filePath: string): number[] {
  const res = runCommand(
    BIOME_BIN,
    [
      'lint',
      '--config-path',
      configPath,
      '--reporter=rdjson',
      '--max-diagnostics=100',
      filePath,
    ],
    ROOT,
  );
  const jsonStart = res.stdout.indexOf('{');
  const parsed = JSON.parse(res.stdout.slice(jsonStart)) as {
    diagnostics: Array<{
      code?: { value?: string };
      location?: { range?: { start?: { line?: number } } };
    }>;
  };
  return parsed.diagnostics
    .filter((d) => d.code?.value === 'plugin')
    .map((d) => d.location?.range?.start?.line ?? -1)
    .sort((a, b) => a - b);
}

function getEslintLines(configPath: string, filePath: string): number[] {
  const res = runCommand(
    ESLINT_BIN,
    ['--no-config-lookup', '-c', configPath, '--format', 'json', filePath],
    dirname(filePath),
  );
  const parsed = JSON.parse(res.stdout) as Array<{
    filePath?: string;
    messages: Array<{
      ruleId: string | null;
      line: number;
      fatal?: boolean;
      message?: string;
    }>;
  }>;
  for (const file of parsed) {
    const fatal = file.messages.find((m) => m.fatal);
    if (fatal) {
      throw new Error(
        `ESLint fatal parse error in ${file.filePath ?? filePath}: ${fatal.message ?? 'unknown'}`,
      );
    }
  }
  return parsed
    .flatMap((file) =>
      file.messages
        .filter((m) => m.ruleId?.startsWith(`${PLUGIN_NAME}/`))
        .map((m) => m.line),
    )
    .sort((a, b) => a - b);
}

describe('gasalarm parity tests (Oxlint, ESLint, Biome JS & Biome GritQL)', () => {
  let tempDir: string;
  let oxlintConfigPath: string;
  let biomeJsConfigPath: string;
  let biomeGritConfigPath: string;
  let eslintConfigPath: string;

  beforeAll(() => {
    tempDir = mkdtempSync(join(tmpdir(), 'gasalarm-test-'));

    // Oxlint config referencing built dist/index.mjs
    oxlintConfigPath = join(tempDir, 'oxlint.json');
    const oxlintConfig = {
      jsPlugins: [resolve(ROOT, 'dist', 'index.mjs')],
      rules: Object.fromEntries(
        RULE_NAMES.map((rule) => [
          `${PLUGIN_NAME}/${rule}`,
          rule === 'no-api-in-loop' ? 'warn' : 'error',
        ]),
      ),
    };
    writeFileSync(
      oxlintConfigPath,
      JSON.stringify(oxlintConfig, null, 2),
      'utf8',
    );

    // Biome config referencing built dist/biome/js/*.js (Biome 2.6+ default JS plugins)
    biomeJsConfigPath = join(tempDir, 'biome.js.json');
    const biomeJsConfig = {
      linter: {
        enabled: true,
        rules: {
          preset: 'none',
        },
      },
      plugins: RULE_NAMES.map((rule) =>
        resolve(ROOT, 'dist', 'biome', 'js', `${rule}.js`),
      ),
    };
    writeFileSync(
      biomeJsConfigPath,
      JSON.stringify(biomeJsConfig, null, 2),
      'utf8',
    );

    // Biome config referencing generated dist/biome/rules/*.grit (GritQL fallback / 2.0–2.5 compat)
    biomeGritConfigPath = join(tempDir, 'biome.grit.json');
    const biomeGritConfig = {
      linter: {
        enabled: true,
        rules: {
          preset: 'none',
        },
      },
      plugins: RULE_NAMES.map((rule) =>
        resolve(ROOT, 'dist', 'biome', 'rules', `${rule}.grit`),
      ),
    };
    writeFileSync(
      biomeGritConfigPath,
      JSON.stringify(biomeGritConfig, null, 2),
      'utf8',
    );

    // ESLint flat config referencing built dist/index.mjs
    eslintConfigPath = join(tempDir, 'eslint.config.mjs');
    const pluginUrl = pathToFileURL(resolve(ROOT, 'dist', 'index.mjs')).href;
    const tseslintUrl = pathToFileURL(
      resolve(
        PLAYGROUND_DIR,
        'node_modules',
        'typescript-eslint',
        'dist',
        'index.js',
      ),
    ).href;
    writeFileSync(
      eslintConfigPath,
      `import gasalarm from '${pluginUrl}';
import tseslint from '${tseslintUrl}';
export default [
  {
    files: ['**/*.{ts,js}'],
    languageOptions: { parser: tseslint.parser },
    plugins: { gasalarm },
    rules: gasalarm.configs.recommended.rules,
  },
];
`,
      'utf8',
    );
  });

  afterAll(() => {
    if (tempDir && existsSync(tempDir)) {
      rmSync(tempDir, { recursive: true, force: true });
    }
  });

  it('generates Biome JS plugins, GritQL plugins, preset.json, and dual biome-manifest.json', () => {
    expect(existsSync(resolve(ROOT, 'dist', 'biome', 'preset.json'))).toBe(
      true,
    );
    const manifestPath = resolve(ROOT, 'biome-manifest.json');
    expect(existsSync(manifestPath)).toBe(true);

    const manifest = JSON.parse(readFileSync(manifestPath, 'utf8')) as {
      version: number;
      plugins: {
        rules: Array<Record<string, string>>;
        presets: Record<string, string[]>;
      };
      configs: Array<Record<string, string>>;
    };
    expect(manifest.version).toBe(1);
    expect(manifest.plugins.presets.recommended).toEqual([...RULE_NAMES]);
    expect(manifest.plugins.presets['recommended-grit']).toEqual(
      RULE_NAMES.map((rule) => `${rule}-grit`),
    );

    const ruleEntries = Object.assign({}, ...manifest.plugins.rules) as Record<
      string,
      string
    >;
    for (const rule of RULE_NAMES) {
      expect(
        existsSync(resolve(ROOT, 'dist', 'biome', 'js', `${rule}.js`)),
      ).toBe(true);
      expect(
        existsSync(resolve(ROOT, 'dist', 'biome', 'rules', `${rule}.grit`)),
      ).toBe(true);
      expect(ruleEntries[rule]).toBe(`./dist/biome/js/${rule}.js`);
      expect(ruleEntries[`${rule}-grit`]).toBe(
        `./dist/biome/rules/${rule}.grit`,
      );
    }
  });

  it('Oxlint reports zero gasalarm diagnostics on valid.ts', () => {
    const res = runCommand(
      OXLINT_BIN,
      ['-c', oxlintConfigPath, '--format=json', VALID_FIXTURE],
      ROOT,
    );
    expect(res.status).toBe(0);
    const parsed = JSON.parse(res.output) as {
      diagnostics: Array<{ code: string }>;
    };
    const gasalarmDiags = parsed.diagnostics.filter((d) =>
      d.code?.includes(PLUGIN_NAME),
    );
    expect(gasalarmDiags).toHaveLength(0);
  });

  it('Oxlint detects all 6 gasalarm rules on invalid.ts', () => {
    const res = runCommand(
      OXLINT_BIN,
      ['-c', oxlintConfigPath, '--format=json', INVALID_FIXTURE],
      ROOT,
    );
    const parsed = JSON.parse(res.output) as {
      diagnostics: Array<{ code: string }>;
    };
    const codes = new Set(parsed.diagnostics.map((d) => d.code));

    for (const rule of RULE_NAMES) {
      expect(
        Array.from(codes).some((c) => c.includes(rule)),
        `Expected Oxlint to report ${rule}, got: ${Array.from(codes).join(', ')}`,
      ).toBe(true);
    }
  });

  it('Biome JS plugins report zero diagnostics on valid.ts', () => {
    const res = runCommand(
      BIOME_BIN,
      ['lint', '--config-path', biomeJsConfigPath, VALID_FIXTURE],
      ROOT,
    );
    expect(res.status, `Biome JS output:\n${res.output}`).toBe(0);
  });

  it('Biome JS plugins detect all 6 rule categories on invalid.ts with ESTree-matching messages', () => {
    const res = runCommand(
      BIOME_BIN,
      [
        'lint',
        '--config-path',
        biomeJsConfigPath,
        '--max-diagnostics=100',
        INVALID_FIXTURE,
      ],
      ROOT,
    );
    expect(res.status).not.toBe(0);
    expect(res.output).toContain("Global 'fetch' is unavailable");
    expect(res.output).toContain("Global 'setTimeout' is unavailable");
    expect(res.output).toContain(
      "Node.js built-in module 'node:fs' is unavailable",
    );
    expect(res.output).toContain("Private class field '#secret'");
    expect(res.output).toContain("Static class field 'version'");
    expect(res.output).toContain("GAS entrypoint 'doGet' must not be async");
    expect(res.output).toContain("Avoid calling 'getValue()' inside a loop");
  });

  it('Biome GritQL plugins report zero diagnostics on valid.ts', () => {
    const res = runCommand(
      BIOME_BIN,
      ['lint', '--config-path', biomeGritConfigPath, VALID_FIXTURE],
      ROOT,
    );
    expect(res.status, `Biome GritQL output:\n${res.output}`).toBe(0);
  });

  it('Biome GritQL plugins detect all 6 rule categories on invalid.ts', () => {
    const res = runCommand(
      BIOME_BIN,
      [
        'lint',
        '--config-path',
        biomeGritConfigPath,
        '--max-diagnostics=100',
        INVALID_FIXTURE,
      ],
      ROOT,
    );
    expect(res.status).not.toBe(0);
    expect(res.output).toContain("Global 'fetch' is unavailable");
    expect(res.output).toContain("Global 'setTimeout' is unavailable");
    expect(res.output).toContain('Node.js built-in module is unavailable');
    expect(res.output).toContain('Private class field');
    expect(res.output).toContain('Static class field');
    expect(res.output).toContain('GAS entrypoint must not be async');
    expect(res.output).toContain(
      'Avoid calling single-cell/single-row GAS APIs inside a loop',
    );
  });

  it('Oxlint, ESLint, Biome JS, and Biome GritQL report identical diagnostic counts and line numbers on valid.ts and invalid.ts', () => {
    expect(getOxlintLines(oxlintConfigPath, VALID_FIXTURE)).toEqual([]);
    expect(getEslintLines(eslintConfigPath, VALID_FIXTURE)).toEqual([]);
    expect(getBiomeLines(biomeJsConfigPath, VALID_FIXTURE)).toEqual([]);
    expect(getBiomeLines(biomeGritConfigPath, VALID_FIXTURE)).toEqual([]);

    const oxlintLines = getOxlintLines(oxlintConfigPath, INVALID_FIXTURE);
    const eslintLines = getEslintLines(eslintConfigPath, INVALID_FIXTURE);
    const biomeJsLines = getBiomeLines(biomeJsConfigPath, INVALID_FIXTURE);
    const biomeGritLines = getBiomeLines(biomeGritConfigPath, INVALID_FIXTURE);

    expect(oxlintLines.length).toBeGreaterThanOrEqual(30);
    expect(eslintLines).toEqual(oxlintLines);
    expect(biomeJsLines).toEqual(oxlintLines);
    expect(biomeGritLines).toEqual(oxlintLines);
  });

  it('detects remaining Web API globals across Oxlint, ESLint, Biome JS, and Biome GritQL', () => {
    const filePath = join(tempDir, 'web-globals.ts');
    writeFileSync(
      filePath,
      `export function moreGlobals() {
  const rs = new ReadableStream();
  const ws = new WritableStream();
  const f = new File([], 'a.txt');
  const err = new DOMException('err');
  const subtle = new SubtleCrypto();
  const ok = URL.canParse('https://example.com');
  return [rs, ws, f, err, subtle, ok];
}
`,
      'utf8',
    );
    const expectedLines = [2, 3, 4, 5, 6, 7];
    expect(getOxlintLines(oxlintConfigPath, filePath)).toEqual(expectedLines);
    expect(getEslintLines(eslintConfigPath, filePath)).toEqual(expectedLines);
    expect(getBiomeLines(biomeJsConfigPath, filePath)).toEqual(expectedLines);
    expect(getBiomeLines(biomeGritConfigPath, filePath)).toEqual(expectedLines);
  });

  it('handles typeof expressions, namespace re-exports, and type-only import edge cases across all 4 engines', () => {
    const edgeFile = join(tempDir, 'edge-cases.ts');
    writeFileSync(
      edgeFile,
      `import type from 'fs';
import type{ Stats } from 'node:fs';
export * as fsNs from 'node:fs';
export type * as pathNs from 'node:path';
export function edgeCases(s: Stats) {
  const t = typeof (globalThis.fetch('https://example.com'));
  const envType = typeof process.env;
  return [type, s, t, envType];
}
`,
      'utf8',
    );
    const expectedLines = [1, 3, 6, 7];
    expect(getOxlintLines(oxlintConfigPath, edgeFile)).toEqual(expectedLines);
    expect(getEslintLines(eslintConfigPath, edgeFile)).toEqual(expectedLines);
    expect(getBiomeLines(biomeJsConfigPath, edgeFile)).toEqual(expectedLines);
    expect(getBiomeLines(biomeGritConfigPath, edgeFile)).toEqual(expectedLines);
  });

  it('respects local/top-level shadowing, bare global aliases, and CST type-only imports across Oxlint, ESLint, and Biome JS', () => {
    const localShadowFile = join(tempDir, 'shadow-local.ts');
    writeFileSync(
      localShadowFile,
      `export function wrapper(fetch: (url: string) => string, globalThis: { fetch: () => string }) {
  return [fetch('https://example.com'), globalThis.fetch()];
}
`,
      'utf8',
    );
    expect(getOxlintLines(oxlintConfigPath, localShadowFile)).toEqual([]);
    expect(getEslintLines(eslintConfigPath, localShadowFile)).toEqual([]);
    expect(getBiomeLines(biomeJsConfigPath, localShadowFile)).toEqual([]);

    const scriptShadowFile = join(tempDir, 'shadow-script.js');
    writeFileSync(
      scriptShadowFile,
      `function fetch(url) {
  return UrlFetchApp.fetch(url);
}
fetch('https://example.com');
`,
      'utf8',
    );
    const scriptEslintConfigPath = join(tempDir, 'eslint.script.config.mjs');
    const pluginUrl = pathToFileURL(resolve(ROOT, 'dist', 'index.mjs')).href;
    writeFileSync(
      scriptEslintConfigPath,
      `import gasalarm from '${pluginUrl}';
export default [
  {
    files: ['**/*.js'],
    languageOptions: { sourceType: 'script' },
    plugins: { gasalarm },
    rules: gasalarm.configs.recommended.rules,
  },
];
`,
      'utf8',
    );
    expect(getOxlintLines(oxlintConfigPath, scriptShadowFile)).toEqual([]);
    expect(getEslintLines(scriptEslintConfigPath, scriptShadowFile)).toEqual(
      [],
    );
    expect(getBiomeLines(biomeJsConfigPath, scriptShadowFile)).toEqual([]);

    // Edge cases previously beyond GritQL: bare identifier aliases,
    // inline comment before `type` specifier, and value import literally named `type`.
    const semanticEdgeFile = join(tempDir, 'semantic-edge.ts');
    writeFileSync(
      semanticEdgeFile,
      `import { /* comment */ type Stats } from 'node:fs';
import { type as osType } from 'node:os';
export { /* comment */ type PathLike } from 'node:fs';
export function semanticEdges(s: Stats, u: URL) {
  const E = TextEncoder;
  const fn = fetch;
  return [osType, s, u, E, fn];
}
`,
      'utf8',
    );
    const expectedSemanticLines = [2, 5, 6];
    expect(getOxlintLines(oxlintConfigPath, semanticEdgeFile)).toEqual(
      expectedSemanticLines,
    );
    expect(getEslintLines(eslintConfigPath, semanticEdgeFile)).toEqual(
      expectedSemanticLines,
    );
    expect(getBiomeLines(biomeJsConfigPath, semanticEdgeFile)).toEqual(
      expectedSemanticLines,
    );

    // Biome JS semantic model distinguishes value bindings from type-only declarations
    // and reports shorthand object property references once.
    const biomeJsSemanticFile = join(tempDir, 'biome-js-semantic.ts');
    writeFileSync(
      biomeJsSemanticFile,
      `type URL = string;
export function buildUrl(u: URL) {
  const parsed = new URL('https://example.com');
  const obj = { fetch };
  return [u, parsed, obj];
}
`,
      'utf8',
    );
    expect(getBiomeLines(biomeJsConfigPath, biomeJsSemanticFile)).toEqual([
      3, 4,
    ]);
  });

  it('handles parenthesized expressions, escaped module specifiers, and method/accessor loop boundaries across Oxlint, ESLint, and Biome JS', () => {
    const regressionFile = join(tempDir, 'biome-review-regressions.ts');
    writeFileSync(
      regressionFile,
      `import '\\u0066s';
export function parenAndEscapeCases(items: number[], range: { getValue(): unknown }) {
  items.map((x => range.getValue()));
  (items.map)(x => range.getValue());
  ((items.map))((x => range.getValue()));
  for (const x of items) { (range.getValue)(); }
  (globalThis).fetch('https://example.com');
  ((globalThis)).fetch('https://example.com');
  const safeType = typeof ((globalThis).fetch);
  const r1 = require(('fs'));
  const r2 = ((require))((('fs')));
  const r3 = import(('fs'));
  const e1 = require('\\x66s');
  const e2 = import('node:\\u{66}s');
  return [items, safeType, r1, r2, r3, e1, e2];
}
export function shadowedParenGlobal(globalThis: { fetch: (u: string) => void }) {
  (globalThis).fetch('https://example.com');
}
export const onEdit = (async () => {});
export const onOpen = ((async function () {}));
export function methodBoundaries(xs: number[], range: { getValue(): unknown }) {
  for (const x of xs) {
    const obj = {
      run(a = range.getValue()) { return [a, range.getValue()]; },
      get v() { return range.getValue(); },
      set v(_x: unknown) { range.getValue(); },
      [String(range.getValue())]() { return x; },
    };
    class Box {
      constructor(a = range.getValue()) { void a; range.getValue(); }
      run() { return range.getValue(); }
      get v() { return range.getValue(); }
      set v(_x: unknown) { range.getValue(); }
      [String(range.getValue())]() { return x; }
    }
    return [obj, Box];
  }
  return null;
}
`,
      'utf8',
    );
    // Lines:
    // 1: import '\u0066s'
    // 3: items.map((x => range.getValue()))
    // 4: (items.map)(x => range.getValue())
    // 5: ((items.map))((x => range.getValue()))
    // 6: for (...) { (range.getValue)(); }
    // 7: (globalThis).fetch(...)
    // 8: ((globalThis)).fetch(...)
    // 10: require(('fs'))
    // 11: ((require))((('fs')))
    // 12: import(('fs'))
    // 13: require('\x66s')
    // 14: import('node:\u{66}s')
    // 20: export const onEdit = (async () => {})
    // 21: export const onOpen = ((async function () {}))
    // 28: [String(range.getValue())]() on object literal
    // 35: [String(range.getValue())]() on class
    const expectedLines = [
      1, 3, 4, 5, 6, 7, 8, 10, 11, 12, 13, 14, 20, 21, 28, 35,
    ];
    expect(getOxlintLines(oxlintConfigPath, regressionFile)).toEqual(
      expectedLines,
    );
    expect(getEslintLines(eslintConfigPath, regressionFile)).toEqual(
      expectedLines,
    );
    expect(getBiomeLines(biomeJsConfigPath, regressionFile)).toEqual(
      expectedLines,
    );

    const biomeRes = runCommand(
      BIOME_BIN,
      [
        'lint',
        '--config-path',
        biomeJsConfigPath,
        '--reporter=rdjson',
        '--max-diagnostics=100',
        regressionFile,
      ],
      ROOT,
    );
    const jsonStart = biomeRes.stdout.indexOf('{');
    const parsed = JSON.parse(biomeRes.stdout.slice(jsonStart)) as {
      diagnostics: Array<{ code?: { value?: string }; message: string }>;
    };
    const messages = parsed.diagnostics
      .filter((d) => d.code?.value === 'plugin')
      .map((d) => d.message);
    expect(messages).toContain(
      "Node.js built-in module 'node:fs' is unavailable in Google Apps Script V8 runtime. Use GAS built-in services (Utilities, DriveApp, UrlFetchApp, etc.) instead.",
    );
    expect(messages).toContain(
      "Node.js built-in module 'fs' is unavailable in Google Apps Script V8 runtime. Use GAS built-in services (Utilities, DriveApp, UrlFetchApp, etc.) instead.",
    );
    for (const msg of messages) {
      expect(msg).not.toContain('\\u{66}');
      expect(msg).not.toContain('\\u0066');
      expect(msg).not.toContain('\\x66');
    }
  });

  it('decodes legacy octal and non-octal decimal escapes in script (.cjs) inputs across Oxlint, ESLint, and Biome JS', () => {
    expect(decodeJsStringLiteral('\\146s')).toBe('fs');
    expect(decodeJsStringLiteral('\\146\\163')).toBe('fs');
    expect(decodeJsStringLiteral('\\01')).toBe('\u0001');
    expect(decodeJsStringLiteral('\\08')).toBe('\u00008');
    expect(decodeJsStringLiteral('\\0')).toBe('\u0000');
    expect(decodeJsStringLiteral('\\8')).toBe('8');
    expect(decodeJsStringLiteral('\\9')).toBe('9');
    expect(decodeJsStringLiteral('\\60')).toBe('0');
    expect(decodeJsStringLiteral('\\377')).toBe('\u00ff');
    expect(decodeJsStringLiteral('\\400')).toBe(' 0');

    const cjsFile = join(tempDir, 'legacy-octal.cjs');
    writeFileSync(
      cjsFile,
      `const a = require('\\146s');
const b = require('\\146\\163');
const c = require('\\01');
const d = require('\\08');
const e = require('\\0');
const f = require('\\8');
const g = require('fs\\0');
const h = require('node:\\146s');
const i = require('\\156ode:fs');
module.exports = [a, b, c, d, e, f, g, h, i];
`,
      'utf8',
    );
    const cjsEslintConfigPath = join(tempDir, 'eslint.cjs.config.mjs');
    const pluginUrl = pathToFileURL(resolve(ROOT, 'dist', 'index.mjs')).href;
    writeFileSync(
      cjsEslintConfigPath,
      `import gasalarm from '${pluginUrl}';
export default [
  {
    files: ['**/*.cjs'],
    languageOptions: { sourceType: 'commonjs' },
    plugins: { gasalarm },
    rules: gasalarm.configs.recommended.rules,
  },
];
`,
      'utf8',
    );
    const expectedCjsLines = [1, 2, 8, 9];
    expect(getOxlintLines(oxlintConfigPath, cjsFile)).toEqual(expectedCjsLines);
    expect(getEslintLines(cjsEslintConfigPath, cjsFile)).toEqual(
      expectedCjsLines,
    );
    expect(getBiomeLines(biomeJsConfigPath, cjsFile)).toEqual(expectedCjsLines);

    const biomeRes = runCommand(
      BIOME_BIN,
      [
        'lint',
        '--config-path',
        biomeJsConfigPath,
        '--reporter=rdjson',
        '--max-diagnostics=100',
        cjsFile,
      ],
      ROOT,
    );
    const jsonStart = biomeRes.stdout.indexOf('{');
    const parsed = JSON.parse(biomeRes.stdout.slice(jsonStart)) as {
      diagnostics: Array<{ code?: { value?: string }; message: string }>;
    };
    const messages = parsed.diagnostics
      .filter((d) => d.code?.value === 'plugin')
      .map((d) => d.message);
    expect(messages).toContain(
      "Node.js built-in module 'fs' is unavailable in Google Apps Script V8 runtime. Use GAS built-in services (Utilities, DriveApp, UrlFetchApp, etc.) instead.",
    );
    expect(messages).toContain(
      "Node.js built-in module 'node:fs' is unavailable in Google Apps Script V8 runtime. Use GAS built-in services (Utilities, DriveApp, UrlFetchApp, etc.) instead.",
    );
    for (const msg of messages) {
      expect(msg).not.toContain('\\146');
      expect(msg).not.toContain('\\156');
    }
  });

  it('detects untagged no-substitution template literals in require() and import() across Oxlint, ESLint, and Biome JS', () => {
    expect(decodeJsStringLiteral('\\u0066s', { template: true })).toBe('fs');
    expect(decodeJsStringLiteral('\\146s', { template: true })).toBeNull();
    expect(decodeJsStringLiteral('\\08', { template: true })).toBeNull();
    expect(decodeJsStringLiteral('\\0', { template: true })).toBe('\u0000');

    const tplFile = join(tempDir, 'template-specifiers.ts');
    writeFileSync(
      tplFile,
      `export function templateSpecifiers(x: string) {
  const a = require(\`node:fs\`);
  const b = require(\`fs\`);
  const c = import(\`node:fs\`);
  const d = import(\`fs\`);
  const e = require((\`fs\`));
  const f = require(\`\\u0066s\`);
  const g = import(\`node:\\u{66}s\`);
  const h = require(\`fs/\${x}\`);
  const i = require(String.raw\`fs\`);
  return [a, b, c, d, e, f, g, h, i];
}
`,
      'utf8',
    );
    const expectedTplLines = [2, 3, 4, 5, 6, 7, 8];
    expect(getOxlintLines(oxlintConfigPath, tplFile)).toEqual(expectedTplLines);
    expect(getEslintLines(eslintConfigPath, tplFile)).toEqual(expectedTplLines);
    expect(getBiomeLines(biomeJsConfigPath, tplFile)).toEqual(expectedTplLines);

    const biomeRes = runCommand(
      BIOME_BIN,
      [
        'lint',
        '--config-path',
        biomeJsConfigPath,
        '--reporter=rdjson',
        '--max-diagnostics=100',
        tplFile,
      ],
      ROOT,
    );
    const jsonStart = biomeRes.stdout.indexOf('{');
    const parsed = JSON.parse(biomeRes.stdout.slice(jsonStart)) as {
      diagnostics: Array<{ code?: { value?: string }; message: string }>;
    };
    const messages = parsed.diagnostics
      .filter((d) => d.code?.value === 'plugin')
      .map((d) => d.message);
    expect(messages).toContain(
      "Node.js built-in module 'fs' is unavailable in Google Apps Script V8 runtime. Use GAS built-in services (Utilities, DriveApp, UrlFetchApp, etc.) instead.",
    );
    expect(messages).toContain(
      "Node.js built-in module 'node:fs' is unavailable in Google Apps Script V8 runtime. Use GAS built-in services (Utilities, DriveApp, UrlFetchApp, etc.) instead.",
    );
    for (const msg of messages) {
      expect(msg).not.toContain('\\u0066');
      expect(msg).not.toContain('\\u{66}');
    }
  });

  describe('playground/fullstack directory-scoped integration', () => {
    it('Oxlint overrides allow browser APIs in src/client and catch GAS violations in src/server', () => {
      const okRes = runCommand(
        OXLINT_BIN,
        [
          '-c',
          'oxlint.config.ts',
          '--format=json',
          'src/client/app.ts',
          'src/server/valid.ts',
        ],
        PLAYGROUND_DIR,
      );
      expect(okRes.status, okRes.output).toBe(0);

      const badRes = runCommand(
        OXLINT_BIN,
        ['-c', 'oxlint.config.ts', '--format=json', 'src/server/invalid.ts'],
        PLAYGROUND_DIR,
      );
      expect(badRes.status).not.toBe(0);
      const parsed = JSON.parse(badRes.output) as {
        diagnostics: Array<{ code: string }>;
      };
      const codes = new Set(parsed.diagnostics.map((d) => d.code));
      for (const rule of RULE_NAMES) {
        expect(Array.from(codes).some((c) => c.includes(rule))).toBe(true);
      }
    });

    it('Biome manifest JS preset with includes allows src/client and catches all 6 rules in src/server', () => {
      const okRes = runCommand(
        BIOME_BIN,
        [
          'lint',
          '--config-path',
          'biome.json',
          'src/client/app.ts',
          'src/server/valid.ts',
        ],
        PLAYGROUND_DIR,
      );
      expect(okRes.status, okRes.output).toBe(0);

      const badRes = runCommand(
        BIOME_BIN,
        ['lint', '--config-path', 'biome.json', 'src/server/invalid.ts'],
        PLAYGROUND_DIR,
      );
      expect(badRes.status).not.toBe(0);
      expect(badRes.output).toContain("Global 'fetch' is unavailable");
      expect(badRes.output).toContain(
        "Node.js built-in module 'node:fs' is unavailable",
      );
      expect(badRes.output).toContain("Private class field '#secret'");
      expect(badRes.output).toContain("Static class field 'version'");
      expect(badRes.output).toContain(
        "GAS entrypoint 'doGet' must not be async",
      );
      expect(badRes.output).toContain(
        "Avoid calling 'getValue()' inside a loop",
      );
    });

    it('Biome manifest GritQL fallback preset (recommended-grit) allows src/client and catches all 6 rules in src/server', () => {
      const gritWorkspace = join(tempDir, 'playground-grit');
      mkdirSync(join(gritWorkspace, 'node_modules', '@ciderjs'), {
        recursive: true,
      });
      symlinkSync(
        ROOT,
        join(gritWorkspace, 'node_modules', '@ciderjs', 'gasalarm'),
        'junction',
      );
      cpSync(join(PLAYGROUND_DIR, 'src'), join(gritWorkspace, 'src'), {
        recursive: true,
      });
      writeFileSync(
        join(gritWorkspace, 'biome.json'),
        JSON.stringify(
          {
            root: true,
            linter: {
              enabled: true,
              rules: {
                preset: 'recommended',
              },
            },
            plugins: [
              {
                path: '@ciderjs/gasalarm/presets/recommended-grit',
                includes: ['src/server/**'],
              },
            ],
          },
          null,
          2,
        ),
        'utf8',
      );

      const okRes = runCommand(
        BIOME_BIN,
        [
          'lint',
          '--config-path',
          'biome.json',
          'src/client/app.ts',
          'src/server/valid.ts',
        ],
        gritWorkspace,
      );
      expect(okRes.status, okRes.output).toBe(0);

      const badRes = runCommand(
        BIOME_BIN,
        ['lint', '--config-path', 'biome.json', 'src/server/invalid.ts'],
        gritWorkspace,
      );
      expect(badRes.status).not.toBe(0);
      expect(badRes.output).toContain("Global 'fetch' is unavailable");
      expect(badRes.output).toContain('Node.js built-in module is unavailable');
      expect(badRes.output).toContain('Private class field');
      expect(badRes.output).toContain('Static class field');
      expect(badRes.output).toContain('GAS entrypoint must not be async');
      expect(badRes.output).toContain(
        'Avoid calling single-cell/single-row GAS APIs inside a loop',
      );
    });

    it('ESLint flat config allows browser APIs in src/client and catches all 6 rules in src/server', () => {
      const okRes = runCommand(
        ESLINT_BIN,
        ['--format', 'json', 'src/client/app.ts', 'src/server/valid.ts'],
        PLAYGROUND_DIR,
      );
      expect(okRes.status, okRes.output).toBe(0);

      const badRes = runCommand(
        ESLINT_BIN,
        ['--format', 'json', 'src/server/invalid.ts'],
        PLAYGROUND_DIR,
      );
      expect(badRes.status).not.toBe(0);
      const parsed = JSON.parse(badRes.output) as Array<{
        messages: Array<{ ruleId: string | null }>;
      }>;
      const ruleIds = new Set(
        parsed.flatMap((file) =>
          file.messages
            .map((m) => m.ruleId)
            .filter((id): id is string => id !== null),
        ),
      );
      for (const rule of RULE_NAMES) {
        expect(
          ruleIds.has(`${PLUGIN_NAME}/${rule}`),
          `Expected ESLint to report ${PLUGIN_NAME}/${rule}, got: ${Array.from(ruleIds).join(', ')}`,
        ).toBe(true);
      }
    });
  });
});
