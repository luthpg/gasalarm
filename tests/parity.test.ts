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
import {
  BIOME_INFO_RULE_NAMES,
  PLUGIN_NAME,
  PRESET_NAMES,
  RECOMMENDED_RULE_NAMES,
  RULE_NAMES,
} from '../src/spec.js';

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

    // Oxlint config referencing built dist/index.mjs (9 shared recommended rules)
    oxlintConfigPath = join(tempDir, 'oxlint.json');
    const oxlintConfig = {
      jsPlugins: [resolve(ROOT, 'dist', 'index.mjs')],
      rules: Object.fromEntries(
        RECOMMENDED_RULE_NAMES.map((rule) => [
          `${PLUGIN_NAME}/${rule}`,
          rule === 'no-api-in-loop' || rule === 'no-top-level-side-effects'
            ? 'warn'
            : 'error',
        ]),
      ),
    };
    writeFileSync(
      oxlintConfigPath,
      JSON.stringify(oxlintConfig, null, 2),
      'utf8',
    );

    // Biome config referencing built dist/biome/js/*.js (9 shared recommended rules)
    biomeJsConfigPath = join(tempDir, 'biome.js.json');
    const biomeJsConfig = {
      linter: {
        enabled: true,
        rules: {
          preset: 'none',
        },
      },
      plugins: RECOMMENDED_RULE_NAMES.map((rule) =>
        resolve(ROOT, 'dist', 'biome', 'js', `${rule}.js`),
      ),
    };
    writeFileSync(
      biomeJsConfigPath,
      JSON.stringify(biomeJsConfig, null, 2),
      'utf8',
    );

    // Biome config referencing generated dist/biome/rules/*.grit (9 shared recommended rules)
    biomeGritConfigPath = join(tempDir, 'biome.grit.json');
    const biomeGritConfig = {
      linter: {
        enabled: true,
        rules: {
          preset: 'none',
        },
      },
      plugins: RECOMMENDED_RULE_NAMES.map((rule) =>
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
    const expectedBiomeRecommended = [
      ...RECOMMENDED_RULE_NAMES,
      ...BIOME_INFO_RULE_NAMES,
    ];
    expect(manifest.version).toBe(1);
    expect(manifest.plugins.presets.recommended).toEqual(
      expectedBiomeRecommended,
    );
    expect(manifest.plugins.presets['recommended-grit']).toEqual(
      expectedBiomeRecommended.map((rule) => `${rule}-grit`),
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

  it('Oxlint detects all 10 recommended gasalarm rules on invalid.ts', () => {
    const res = runCommand(
      OXLINT_BIN,
      ['-c', oxlintConfigPath, '--format=json', INVALID_FIXTURE],
      ROOT,
    );
    const parsed = JSON.parse(res.output) as {
      diagnostics: Array<{ code: string }>;
    };
    const codes = new Set(parsed.diagnostics.map((d) => d.code));

    for (const rule of RECOMMENDED_RULE_NAMES) {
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

  it('Biome JS plugins detect all 10 recommended rule categories on invalid.ts with ESTree-matching messages', () => {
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
    expect(res.output).toContain(
      "[gasalarm/no-unsupported-globals] Global 'fetch' is unavailable",
    );
    expect(res.output).toContain(
      "[gasalarm/no-unsupported-globals] Global 'setTimeout' is unavailable",
    );
    expect(res.output).toContain(
      "[gasalarm/no-node-builtins] Node.js built-in module 'node:fs' is unavailable",
    );
    expect(res.output).toContain(
      "[gasalarm/no-private-fields] Private class field '#secret'",
    );
    expect(res.output).toContain(
      "[gasalarm/no-static-class-fields] Static class field 'version'",
    );
    expect(res.output).toContain(
      "[gasalarm/no-async-trigger] GAS entrypoint 'doGet' must not be async",
    );
    expect(res.output).toContain(
      "[gasalarm/no-api-in-loop] Avoid calling 'getValue()' inside a loop",
    );
    expect(res.output).toContain(
      "[gasalarm/no-unsupported-syntax] Dynamic 'import()' is unsupported",
    );
    expect(res.output).toContain(
      "[gasalarm/no-top-level-side-effects] Avoid calling GAS service 'PropertiesService' at the top level",
    );
    expect(res.output).toContain(
      "[gasalarm/no-simple-trigger-restricted-api] API 'SpreadsheetApp.openById()' cannot be used inside simple trigger 'onOpen'",
    );
    expect(res.output).toContain(
      "[gasalarm/require-lock-release] Avoid calling 'waitLock()' directly on 'LockService.getScriptLock()'",
    );
  });

  it('Biome GritQL plugins report zero diagnostics on valid.ts', () => {
    const res = runCommand(
      BIOME_BIN,
      ['lint', '--config-path', biomeGritConfigPath, VALID_FIXTURE],
      ROOT,
    );
    expect(res.status, `Biome GritQL output:\n${res.output}`).toBe(0);
  });

  it('Biome GritQL plugins detect all 10 recommended rule categories on invalid.ts', () => {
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
    expect(res.output).toContain(
      "[gasalarm/no-unsupported-globals] Global 'fetch' is unavailable",
    );
    expect(res.output).toContain(
      "[gasalarm/no-unsupported-globals] Global 'setTimeout' is unavailable",
    );
    expect(res.output).toContain(
      '[gasalarm/no-node-builtins] Node.js built-in module is unavailable',
    );
    expect(res.output).toContain(
      '[gasalarm/no-private-fields] Private class field',
    );
    expect(res.output).toContain(
      '[gasalarm/no-static-class-fields] Static class field',
    );
    expect(res.output).toContain(
      '[gasalarm/no-async-trigger] GAS entrypoint must not be async',
    );
    expect(res.output).toContain(
      '[gasalarm/no-api-in-loop] Avoid calling single-cell/single-row GAS APIs inside a loop',
    );
    expect(res.output).toContain(
      "[gasalarm/no-unsupported-syntax] Dynamic 'import()' is unsupported",
    );
    expect(res.output).toContain(
      '[gasalarm/no-top-level-side-effects] Avoid calling GAS service at the top level',
    );
    expect(res.output).toContain(
      '[gasalarm/no-simple-trigger-restricted-api] This API cannot be used inside simple triggers',
    );
    expect(res.output).toContain(
      "[gasalarm/require-lock-release] Avoid calling 'tryLock()'/'waitLock()' directly on 'LockService.get*Lock()'",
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

    expect(oxlintLines.length).toBeGreaterThanOrEqual(45);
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
      "[gasalarm/no-node-builtins] Node.js built-in module 'node:fs' is unavailable in Google Apps Script V8 runtime. Use GAS built-in services (Utilities, DriveApp, UrlFetchApp, etc.) instead.",
    );
    expect(messages).toContain(
      "[gasalarm/no-node-builtins] Node.js built-in module 'fs' is unavailable in Google Apps Script V8 runtime. Use GAS built-in services (Utilities, DriveApp, UrlFetchApp, etc.) instead.",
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
      "[gasalarm/no-node-builtins] Node.js built-in module 'fs' is unavailable in Google Apps Script V8 runtime. Use GAS built-in services (Utilities, DriveApp, UrlFetchApp, etc.) instead.",
    );
    expect(messages).toContain(
      "[gasalarm/no-node-builtins] Node.js built-in module 'node:fs' is unavailable in Google Apps Script V8 runtime. Use GAS built-in services (Utilities, DriveApp, UrlFetchApp, etc.) instead.",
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
      "[gasalarm/no-node-builtins] Node.js built-in module 'fs' is unavailable in Google Apps Script V8 runtime. Use GAS built-in services (Utilities, DriveApp, UrlFetchApp, etc.) instead.",
    );
    expect(messages).toContain(
      "[gasalarm/no-node-builtins] Node.js built-in module 'node:fs' is unavailable in Google Apps Script V8 runtime. Use GAS built-in services (Utilities, DriveApp, UrlFetchApp, etc.) instead.",
    );
    for (const msg of messages) {
      expect(msg).not.toContain('\\u0066');
      expect(msg).not.toContain('\\u{66}');
    }
  });

  it('detects all 8 added DOM/Web globals across Oxlint, ESLint, Biome JS, and Biome GritQL', () => {
    const domFile = join(tempDir, 'dom-globals.ts');
    writeFileSync(
      domFile,
      `export function badDom() {
  const a = document.getElementById('root');
  const b = localStorage.getItem('k');
  const c = sessionStorage.getItem('k');
  const d = indexedDB.open('db');
  const e = HTMLElement.prototype;
  const f = new Worker('w.js');
  const g = new BroadcastChannel('ch');
  const h = new MessageChannel();
  return [a, b, c, d, e, f, g, h];
}
`,
      'utf8',
    );
    const expected = [2, 3, 4, 5, 6, 7, 8, 9];
    expect(getOxlintLines(oxlintConfigPath, domFile)).toEqual(expected);
    expect(getEslintLines(eslintConfigPath, domFile)).toEqual(expected);
    expect(getBiomeLines(biomeJsConfigPath, domFile)).toEqual(expected);
    expect(getBiomeLines(biomeGritConfigPath, domFile)).toEqual(expected);
  });

  it('detects all 7 unsupported syntaxes with cross-rule deduplication across all 4 engines', () => {
    const synFile = join(tempDir, 'unsupported-syntax.ts');
    writeFileSync(
      synFile,
      `const awaited = await Promise.resolve(1);
for await (const item of [Promise.resolve(1)]) { void item; }
const dynLocal = import('./local.js');
const dynNode = import('fs');
const metaUrl = import.meta.url;
export class SyntaxClass {
  static #privStatic = 1;
  static accessor staticAcc = 2;
  static { void SyntaxClass.#privStatic; }
  accessor instAcc = 3;
}
export function useUsing(d: Disposable, ad: AsyncDisposable) {
  using a = d;
  for (using b of [d]) { void b; }
  const fn = async () => {
    await using c = ad;
    return [a, c];
  };
  return fn;
}
const re1 = /[a-z]/v;
const re2 = new RegExp('[a-z]', 'gv');
const re3 = RegExp('[a-z]', 'v');
export { awaited, dynLocal, dynNode, metaUrl, re1, re2, re3 };
`,
      'utf8',
    );
    // Dedup guarantees:
    // line 4: import('fs') -> 1 diagnostic (no-node-builtins only)
    // line 5: import.meta.url -> 1 diagnostic (MetaProperty only)
    // line 7: static #privStatic = 1 -> 1 diagnostic (no-private-fields only)
    // line 8: static accessor staticAcc = 2 -> 1 diagnostic (no-unsupported-syntax only)
    // line 9: static { void SyntaxClass.#privStatic; } -> 2 diagnostics (staticBlock + #privStatic ref)
    const expected = [1, 2, 3, 4, 5, 7, 8, 9, 9, 10, 13, 14, 16, 21, 22, 23];
    expect(getOxlintLines(oxlintConfigPath, synFile)).toEqual(expected);
    expect(getEslintLines(eslintConfigPath, synFile)).toEqual(expected);
    expect(getBiomeLines(biomeJsConfigPath, synFile)).toEqual(expected);
    expect(getBiomeLines(biomeGritConfigPath, synFile)).toEqual(expected);
  });

  it('detects top-level GAS side effects once per chain and ignores function/class scopes across all 4 engines', () => {
    const topFile = join(tempDir, 'top-level-side-effects.ts');
    writeFileSync(
      topFile,
      `const props = PropertiesService.getScriptProperties().getProperty('API_KEY');
const ss = SpreadsheetApp.getActiveSpreadsheet().getSheetByName('Data');
if (props) {
  CacheService.getScriptCache().put('k', 'v');
}
export function insideFn() {
  return PropertiesService.getScriptProperties().getProperty('OK');
}
export class Holder {
  read() {
    return SpreadsheetApp.getActiveSpreadsheet();
  }
}
export { ss };
`,
      'utf8',
    );
    const expected = [1, 2, 4];
    expect(getOxlintLines(oxlintConfigPath, topFile)).toEqual(expected);
    expect(getEslintLines(eslintConfigPath, topFile)).toEqual(expected);
    expect(getBiomeLines(biomeJsConfigPath, topFile)).toEqual(expected);
    expect(getBiomeLines(biomeGritConfigPath, topFile)).toEqual(expected);
  });

  it('detects direct simple-trigger restricted APIs with chain dedup and Protection exclusion across all 4 engines', () => {
    const directFile = join(tempDir, 'simple-trigger-direct.ts');
    writeFileSync(
      directFile,
      `export function onOpen() {
  SpreadsheetApp.openById('id').addEditor('u@example.com');
  SpreadsheetApp.openByUrl('https://docs.google.com/spreadsheets/d/1');
  SpreadsheetApp.create('New');
  UrlFetchApp.fetch('https://example.com');
  DriveApp.getRootFolder();
  MailApp.getRemainingDailyQuota();
  ScriptApp.getOAuthToken();
  ScriptApp.newTrigger('run');
  SpreadsheetApp.getUi().showSidebar(HtmlService.createHtmlOutput('<b>x</b>'));
  SpreadsheetApp.getActiveSpreadsheet().addEditor('u@example.com');
  SpreadsheetApp.getActiveSpreadsheet().setSharing(DriveApp.Access.ANYONE, DriveApp.Permission.VIEW);
  const sheet = SpreadsheetApp.getActiveSpreadsheet().getActiveSheet();
  sheet.protect().addEditor('ok@example.com');
  sheet.getRange('A1').protect().removeEditor('ok@example.com');
  PropertiesService.getScriptProperties().setProperty('k', 'v');
  CacheService.getUserCache().put('k', 'v');
  const lock = LockService.getDocumentLock();
  if (lock.tryLock(100)) {
    try {
      void lock;
    } finally {
      lock.releaseLock();
    }
  }
  ScriptApp.getScriptId();
  ScriptApp.getAuthorizationInfo(ScriptApp.AuthMode.LIMITED);
  Maps.newGeocoder();
  SpreadsheetApp.getUi().alert('ok');
  SpreadsheetApp.getActiveSpreadsheet().toast('ok');
}
export function onInstall() {
  UrlFetchApp.fetch('https://example.com/install');
}
export function doGet() {
  UrlFetchApp.fetch('https://example.com/get');
}
export function onFormSubmit() {
  MailApp.sendEmail('a@example.com', 's', 'b');
}
`,
      'utf8',
    );
    // Line 2 has chained openById + addEditor -> deduplicated to 1 diagnostic.
    // Lines 14-23 (Protection.addEditor/removeEditor, Properties/Cache/Lock, getScriptId/getAuthorizationInfo, Maps, alert, toast) are allowed.
    // onInstall / doGet / onFormSubmit are exempt.
    const expected = [2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12];
    expect(getOxlintLines(oxlintConfigPath, directFile)).toEqual(expected);
    expect(getEslintLines(eslintConfigPath, directFile)).toEqual(expected);
    expect(getBiomeLines(biomeJsConfigPath, directFile)).toEqual(expected);
    expect(getBiomeLines(biomeGritConfigPath, directFile)).toEqual(expected);
  });

  it('tracks indirect helper calls, guards recursion cycles, and excludes Protection variables across Oxlint, ESLint, and Biome JS', () => {
    const indirectFile = join(tempDir, 'simple-trigger-indirect.ts');
    writeFileSync(
      indirectFile,
      `function fetchRemote() {
  return UrlFetchApp.fetch('https://example.com');
}
function intermediate() {
  return fetchRemote();
}
function ping(n: number): number {
  return n > 0 ? pong(n - 1) : 0;
}
function pong(n: number): number {
  return n > 0 ? ping(n - 1) : 0;
}
export function onEdit() {
  intermediate();
  ping(2);
  const sheet = SpreadsheetApp.getActiveSpreadsheet().getActiveSheet();
  const protection = sheet.protect();
  protection.addEditor('ok@example.com');
  const protections = sheet.getProtections(SpreadsheetApp.ProtectionType.RANGE);
  for (const p of protections) {
    p.removeEditor('ok@example.com');
  }
  protections.forEach((p) => {
    p.addEditors(['ok@example.com']);
  });
}
export function manualRun() {
  intermediate();
}
`,
      'utf8',
    );
    // Only line 14 (intermediate() call inside onEdit) is reported;
    // helper definitions, manualRun, recursion cycle ping/pong, and Protection variables are all clean.
    const expected = [14];
    expect(getOxlintLines(oxlintConfigPath, indirectFile)).toEqual(expected);
    expect(getEslintLines(eslintConfigPath, indirectFile)).toEqual(expected);
    expect(getBiomeLines(biomeJsConfigPath, indirectFile)).toEqual(expected);
  });

  it('reports simple-trigger user identity risks with Biome INFO (--error-on-warnings exit 0) and ESTree opt-in parity', async () => {
    const { recommendedRules } = await import(
      pathToFileURL(resolve(ROOT, 'dist', 'index.mjs')).href
    );
    expect(
      recommendedRules[`${PLUGIN_NAME}/no-simple-trigger-user-identity`],
    ).toBeUndefined();
    expect(
      recommendedRules[`${PLUGIN_NAME}/no-container-bound-api`],
    ).toBeUndefined();

    const identityOxlintCfg = join(tempDir, 'oxlint.identity.json');
    writeFileSync(
      identityOxlintCfg,
      JSON.stringify({
        jsPlugins: [resolve(ROOT, 'dist', 'index.mjs')],
        rules: {
          [`${PLUGIN_NAME}/no-simple-trigger-user-identity`]: 'warn',
        },
      }),
      'utf8',
    );
    const identityEslintCfg = join(tempDir, 'eslint.identity.config.mjs');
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
      identityEslintCfg,
      `import gasalarm from '${pluginUrl}';
import tseslint from '${tseslintUrl}';
export default [
  {
    files: ['**/*.ts'],
    languageOptions: { parser: tseslint.parser },
    plugins: { gasalarm },
    rules: { '${PLUGIN_NAME}/no-simple-trigger-user-identity': 'warn' },
  },
];
`,
      'utf8',
    );
    const identityBiomeJsCfg = join(tempDir, 'biome.identity.js.json');
    writeFileSync(
      identityBiomeJsCfg,
      JSON.stringify({
        linter: { enabled: true, rules: { preset: 'none' } },
        plugins: [
          resolve(
            ROOT,
            'dist',
            'biome',
            'js',
            'no-simple-trigger-user-identity.js',
          ),
        ],
      }),
      'utf8',
    );
    const identityBiomeGritCfg = join(tempDir, 'biome.identity.grit.json');
    writeFileSync(
      identityBiomeGritCfg,
      JSON.stringify({
        linter: { enabled: true, rules: { preset: 'none' } },
        plugins: [
          resolve(
            ROOT,
            'dist',
            'biome',
            'rules',
            'no-simple-trigger-user-identity.grit',
          ),
        ],
      }),
      'utf8',
    );

    const directIdentityFile = join(tempDir, 'user-identity-direct.ts');
    writeFileSync(
      directIdentityFile,
      `export function onOpen(e: { user: { getEmail(): string } }) {
  const a = Session.getActiveUser().getEmail();
  const b = Session.getEffectiveUser().getEmail();
  const c = e.user.getEmail();
  const safe = Session.getTemporaryActiveUserKey();
  return [a, b, c, safe];
}
export function manualHelper(e: { user: { getEmail(): string } }) {
  return [Session.getActiveUser().getEmail(), e.user.getEmail()];
}
`,
      'utf8',
    );
    const expectedDirect = [2, 3, 4];
    expect(getOxlintLines(identityOxlintCfg, directIdentityFile)).toEqual(
      expectedDirect,
    );
    expect(getEslintLines(identityEslintCfg, directIdentityFile)).toEqual(
      expectedDirect,
    );
    expect(getBiomeLines(identityBiomeJsCfg, directIdentityFile)).toEqual(
      expectedDirect,
    );
    expect(getBiomeLines(identityBiomeGritCfg, directIdentityFile)).toEqual(
      expectedDirect,
    );

    // Biome INFO diagnostics must exit 0 even with --error-on-warnings
    for (const cfg of [identityBiomeJsCfg, identityBiomeGritCfg]) {
      const infoRes = runCommand(
        BIOME_BIN,
        [
          'lint',
          '--config-path',
          cfg,
          '--error-on-warnings',
          '--reporter=rdjson',
          directIdentityFile,
        ],
        ROOT,
      );
      expect(infoRes.status, infoRes.output).toBe(0);
      const jsonStart = infoRes.stdout.indexOf('{');
      const parsed = JSON.parse(infoRes.stdout.slice(jsonStart)) as {
        diagnostics: Array<{ code?: { value?: string }; severity?: string }>;
      };
      const pluginDiags = parsed.diagnostics.filter(
        (d) => d.code?.value === 'plugin',
      );
      expect(pluginDiags).toHaveLength(3);
      for (const diag of pluginDiags) {
        expect(diag.severity).toBe('INFO');
      }
    }

    // Indirect helper tracking + destructuring + inner param shadowing (3 engines: Oxlint, ESLint, Biome JS)
    const indirectIdentityFile = join(tempDir, 'user-identity-indirect.ts');
    writeFileSync(
      indirectIdentityFile,
      `function readCurrentEmail() {
  return Session.getActiveUser().getEmail();
}
export function onEdit({ user }: { user: { getEmail(): string } }) {
  const email = readCurrentEmail();
  return [user, email];
}
export function onSelectionChange(e: { user: unknown }) {
  const inner = (e: { user: unknown }) => e.user;
  return [inner({ user: 'local' }), e.user];
}
`,
      'utf8',
    );
    const expectedIndirect = [4, 5, 10];
    expect(getOxlintLines(identityOxlintCfg, indirectIdentityFile)).toEqual(
      expectedIndirect,
    );
    expect(getEslintLines(identityEslintCfg, indirectIdentityFile)).toEqual(
      expectedIndirect,
    );
    expect(getBiomeLines(identityBiomeJsCfg, indirectIdentityFile)).toEqual(
      expectedIndirect,
    );
  });

  it('detects opt-in container-bound GAS APIs across all 4 engines and respects shadowing in ESTree and Biome JS', () => {
    const cbOxlintCfg = join(tempDir, 'oxlint.container.json');
    writeFileSync(
      cbOxlintCfg,
      JSON.stringify({
        jsPlugins: [resolve(ROOT, 'dist', 'index.mjs')],
        rules: {
          [`${PLUGIN_NAME}/no-container-bound-api`]: 'error',
        },
      }),
      'utf8',
    );
    const cbEslintCfg = join(tempDir, 'eslint.container.config.mjs');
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
      cbEslintCfg,
      `import gasalarm from '${pluginUrl}';
import tseslint from '${tseslintUrl}';
export default [
  {
    files: ['**/*.ts'],
    languageOptions: { parser: tseslint.parser },
    plugins: { gasalarm },
    rules: { '${PLUGIN_NAME}/no-container-bound-api': 'error' },
  },
];
`,
      'utf8',
    );
    const cbBiomeJsCfg = join(tempDir, 'biome.container.js.json');
    writeFileSync(
      cbBiomeJsCfg,
      JSON.stringify({
        linter: { enabled: true, rules: { preset: 'none' } },
        plugins: [
          resolve(ROOT, 'dist', 'biome', 'js', 'no-container-bound-api.js'),
        ],
      }),
      'utf8',
    );
    const cbBiomeGritCfg = join(tempDir, 'biome.container.grit.json');
    writeFileSync(
      cbBiomeGritCfg,
      JSON.stringify({
        linter: { enabled: true, rules: { preset: 'none' } },
        plugins: [
          resolve(
            ROOT,
            'dist',
            'biome',
            'rules',
            'no-container-bound-api.grit',
          ),
        ],
      }),
      'utf8',
    );

    const cbFile = join(tempDir, 'container-bound.ts');
    writeFileSync(
      cbFile,
      `export function badStandalone() {
  SpreadsheetApp.getActiveSpreadsheet();
  SpreadsheetApp.getActive();
  SpreadsheetApp.getActiveSheet();
  SpreadsheetApp.getActiveRange();
  SpreadsheetApp.getUi();
  DocumentApp.getActiveDocument();
  DocumentApp.getUi();
  SlidesApp.getActivePresentation();
  SlidesApp.getUi();
  FormApp.getActiveForm();
  FormApp.getUi();
  LockService.getDocumentLock();
  PropertiesService.getDocumentProperties();
  CacheService.getDocumentCache();
}
export function okStandalone() {
  SpreadsheetApp.openById('id');
  PropertiesService.getScriptProperties();
  CacheService.getUserCache();
  LockService.getScriptLock();
}
`,
      'utf8',
    );
    const expectedCb = [2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15];
    expect(getOxlintLines(cbOxlintCfg, cbFile)).toEqual(expectedCb);
    expect(getEslintLines(cbEslintCfg, cbFile)).toEqual(expectedCb);
    expect(getBiomeLines(cbBiomeJsCfg, cbFile)).toEqual(expectedCb);
    expect(getBiomeLines(cbBiomeGritCfg, cbFile)).toEqual(expectedCb);

    const cbShadowFile = join(tempDir, 'container-bound-shadow.ts');
    writeFileSync(
      cbShadowFile,
      `export function shadowed(SpreadsheetApp: { getActiveSpreadsheet(): void }) {
  SpreadsheetApp.getActiveSpreadsheet();
  SpreadsheetApp['getActiveSpreadsheet']();
}
export function bracketContainerBound() {
  SpreadsheetApp['getUi']();
  PropertiesService[\`getDocumentProperties\`]();
}
`,
      'utf8',
    );
    expect(getOxlintLines(cbOxlintCfg, cbShadowFile)).toEqual([6, 7]);
    expect(getEslintLines(cbEslintCfg, cbShadowFile)).toEqual([6, 7]);
    expect(getBiomeLines(cbBiomeJsCfg, cbShadowFile)).toEqual([6, 7]);
  });

  it('handles PR #6 review regressions: comment-separated syntax, RegExp flags, computed keys, trigger forms, receiver chains, default params, Protection scoping, and bracket/destructured keys', () => {
    // 1. 4-engine parity cases (#1, #2, #3, #4, #5, #6, #7, #10)
    const fourEngineFile = join(tempDir, 'pr6-four-engine.ts');
    writeFileSync(
      fourEngineFile,
      `const value = 'g';
const okTemplate = new RegExp('x', \`\${value}\`);
const okVerticalTab = new RegExp('x', '\\v');
const badEscapedBackslashV = new RegExp('x', '\\\\v');
const badHexV = RegExp('x', '\\x76');
const badUnicodeV = new RegExp('x', '\\u0076');
const badTemplateV = RegExp('x', \`v\`);
for /* comment */ await (const item of items) {
  void item;
}
async function usingWithComment(getRes: () => Disposable, list: AsyncDisposable[]) {
  await /* comment */ using r = getRes();
  for (await /* comment */ using a of list) {
    void [r, a];
  }
}
const computedSideEffects = {
  [PropertiesService.getScriptProperties().getProperty('K')]() {
    return PropertiesService.getScriptProperties();
  },
  get [PropertiesService.getScriptProperties().getProperty('G')]() {
    return PropertiesService.getScriptProperties();
  },
};
const computedAwait = {
  [await Promise.resolve('m')]() {
    return 1;
  },
};
class ComputedAwaitClass {
  [await Promise.resolve('c')]() {
    return 1;
  }
  async okMethod() {
    return await Promise.resolve(1);
  }
}
const onEdit = function handler() {
  UrlFetchApp.fetch('https://example.com');
};
const onSelectionChange = e => {
  void e;
  UrlFetchApp.fetch('https://example.com');
};
function onOpen(sheet: any) {
  sheet.protect().setWarningOnly(true).addEditor('ok@example.com');
  sheet.getRange('A1').protect().getRange().getSheet().getParent().addEditor('bad@example.com');
  SpreadsheetApp.getActiveSpreadsheet().getSheetByName('DriveApp.').getParent().addEditor('bad@example.com');
  SpreadsheetApp.getActiveSpreadsheet().getSheetByName('.protect(').getParent().addEditor('bad@example.com');
}
export {
  okTemplate,
  okVerticalTab,
  badEscapedBackslashV,
  badHexV,
  badUnicodeV,
  badTemplateV,
  usingWithComment,
  computedSideEffects,
  computedAwait,
  ComputedAwaitClass,
  onEdit,
  onSelectionChange,
  onOpen,
};
`,
      'utf8',
    );
    const expectedFourEngine = [
      4, 5, 6, 7, 8, 12, 13, 18, 21, 26, 31, 39, 43, 47, 48, 49,
    ];
    expect(getOxlintLines(oxlintConfigPath, fourEngineFile)).toEqual(
      expectedFourEngine,
    );
    expect(getEslintLines(eslintConfigPath, fourEngineFile)).toEqual(
      expectedFourEngine,
    );
    expect(getBiomeLines(biomeJsConfigPath, fourEngineFile)).toEqual(
      expectedFourEngine,
    );
    expect(getBiomeLines(biomeGritConfigPath, fourEngineFile)).toEqual(
      expectedFourEngine,
    );

    // 2. 3-engine semantic cases (#9 default params, #11 scoped Protection bindings)
    const threeEngineFile = join(tempDir, 'pr6-three-engine.ts');
    writeFileSync(
      threeEngineFile,
      `function helperWithDefault(value = UrlFetchApp.fetch('https://example.com')) {
  return value;
}
function nestedCaller() {
  return helperWithDefault();
}
export function onOpen(sheet: any) {
  const target = SpreadsheetApp.getActiveSpreadsheet();
  {
    const target = sheet.protect();
    target.addEditor('ok@example.com');
  }
  target.addEditor('bad@example.com');
  return nestedCaller();
}
`,
      'utf8',
    );
    const expectedThreeEngine = [13, 14];
    expect(getOxlintLines(oxlintConfigPath, threeEngineFile)).toEqual(
      expectedThreeEngine,
    );
    expect(getEslintLines(eslintConfigPath, threeEngineFile)).toEqual(
      expectedThreeEngine,
    );
    expect(getBiomeLines(biomeJsConfigPath, threeEngineFile)).toEqual(
      expectedThreeEngine,
    );

    // 3. 3-engine user-identity bracket notation & destructured string keys (#9, #15, #16)
    const idOxlintCfg = join(tempDir, 'oxlint.id-pr6.json');
    writeFileSync(
      idOxlintCfg,
      JSON.stringify({
        jsPlugins: [resolve(ROOT, 'dist', 'index.mjs')],
        rules: { [`${PLUGIN_NAME}/no-simple-trigger-user-identity`]: 'warn' },
      }),
      'utf8',
    );
    const idEslintCfg = join(tempDir, 'eslint.id-pr6.config.mjs');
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
      idEslintCfg,
      `import gasalarm from '${pluginUrl}';
import tseslint from '${tseslintUrl}';
export default [
  {
    files: ['**/*.ts'],
    languageOptions: { parser: tseslint.parser },
    plugins: { gasalarm },
    rules: { '${PLUGIN_NAME}/no-simple-trigger-user-identity': 'warn' },
  },
];
`,
      'utf8',
    );
    const idBiomeJsCfg = join(tempDir, 'biome.id-pr6.js.json');
    writeFileSync(
      idBiomeJsCfg,
      JSON.stringify({
        linter: { enabled: true, rules: { preset: 'none' } },
        plugins: [
          resolve(
            ROOT,
            'dist',
            'biome',
            'js',
            'no-simple-trigger-user-identity.js',
          ),
        ],
      }),
      'utf8',
    );
    const idFile = join(tempDir, 'pr6-user-identity.ts');
    writeFileSync(
      idFile,
      `function readDefault(u = Session['getActiveUser']()) {
  return u;
}
export function onOpen(e: any) {
  const lookup: Record<string, unknown> = {};
  const safe = lookup[e];
  const a = e['user'];
  const b = e[\`user\`];
  const c = Session['getEffectiveUser']();
  return [safe, a, b, c, readDefault()];
}
export function onEdit({ 'user': u }: any) {
  return u;
}
export function onSelectionChange({ ['user']: u }: any) {
  return u;
}
`,
      'utf8',
    );
    const expectedIdLines = [7, 8, 9, 10, 12, 15];
    expect(getOxlintLines(idOxlintCfg, idFile)).toEqual(expectedIdLines);
    expect(getEslintLines(idEslintCfg, idFile)).toEqual(expectedIdLines);
    expect(getBiomeLines(idBiomeJsCfg, idFile)).toEqual(expectedIdLines);
  });

  it('handles PR #6 Round 2 regressions: chained sharing dedup, reduce accumulator Protection check, type-only shadowing, and user-identity message accuracy', () => {
    // 1. Chained sharing methods (#1) across all 4 engines (function declaration + arrow function)
    const chainedSharingFile = join(tempDir, 'pr6-r2-chained-sharing.ts');
    writeFileSync(
      chainedSharingFile,
      `export function onEdit() {
  SpreadsheetApp.getActiveSpreadsheet().addEditor('a@example.com').removeEditor('b@example.com');
}
export const onOpen = () => {
  SpreadsheetApp.getActiveSpreadsheet().addViewer('a@example.com').removeViewer('b@example.com');
};
`,
      'utf8',
    );
    const expectedChained = [2, 5];
    expect(getOxlintLines(oxlintConfigPath, chainedSharingFile)).toEqual(
      expectedChained,
    );
    expect(getEslintLines(eslintConfigPath, chainedSharingFile)).toEqual(
      expectedChained,
    );
    expect(getBiomeLines(biomeJsConfigPath, chainedSharingFile)).toEqual(
      expectedChained,
    );
    expect(getBiomeLines(biomeGritConfigPath, chainedSharingFile)).toEqual(
      expectedChained,
    );

    // 2. Protection[] reduce accumulator vs element & forEach (#2) across Oxlint, ESLint, Biome JS
    const reduceFile = join(tempDir, 'pr6-r2-reduce-protection.ts');
    writeFileSync(
      reduceFile,
      `export function onEdit(sheet: any) {
  sheet.getProtections(SpreadsheetApp.ProtectionType.RANGE).reduce(
    (book: any, protection: any) => {
      book.addEditor('bad@example.com');
      protection.addEditor('ok@example.com');
      return book;
    },
    SpreadsheetApp.getActiveSpreadsheet(),
  );
  sheet.getProtections(SpreadsheetApp.ProtectionType.RANGE).forEach((p: any) => {
    p.addEditor('ok@example.com');
  });
}
`,
      'utf8',
    );
    const expectedReduce = [4];
    expect(getOxlintLines(oxlintConfigPath, reduceFile)).toEqual(
      expectedReduce,
    );
    expect(getEslintLines(eslintConfigPath, reduceFile)).toEqual(
      expectedReduce,
    );
    expect(getBiomeLines(biomeJsConfigPath, reduceFile)).toEqual(
      expectedReduce,
    );

    // 3. Type-only declarations must not shadow runtime globals/services (#3) across Oxlint, ESLint, Biome JS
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
    const typeShadowOxCfg = join(tempDir, 'oxlint.type-shadow.json');
    writeFileSync(
      typeShadowOxCfg,
      JSON.stringify({
        jsPlugins: [resolve(ROOT, 'dist', 'index.mjs')],
        rules: {
          [`${PLUGIN_NAME}/no-unsupported-globals`]: 'error',
          [`${PLUGIN_NAME}/no-top-level-side-effects`]: 'warn',
          [`${PLUGIN_NAME}/no-container-bound-api`]: 'error',
        },
      }),
      'utf8',
    );
    const typeShadowEsCfg = join(tempDir, 'eslint.type-shadow.config.mjs');
    writeFileSync(
      typeShadowEsCfg,
      `import gasalarm from '${pluginUrl}';
import tseslint from '${tseslintUrl}';
export default [
  {
    files: ['**/*.ts'],
    languageOptions: { parser: tseslint.parser },
    plugins: { gasalarm },
    rules: {
      '${PLUGIN_NAME}/no-unsupported-globals': 'error',
      '${PLUGIN_NAME}/no-top-level-side-effects': 'warn',
      '${PLUGIN_NAME}/no-container-bound-api': 'error',
    },
  },
];
`,
      'utf8',
    );
    const typeShadowBiomeJsCfg = join(tempDir, 'biome.type-shadow.js.json');
    writeFileSync(
      typeShadowBiomeJsCfg,
      JSON.stringify({
        linter: { enabled: true, rules: { preset: 'none' } },
        plugins: [
          resolve(ROOT, 'dist', 'biome', 'js', 'no-unsupported-globals.js'),
          resolve(ROOT, 'dist', 'biome', 'js', 'no-top-level-side-effects.js'),
          resolve(ROOT, 'dist', 'biome', 'js', 'no-container-bound-api.js'),
        ],
      }),
      'utf8',
    );
    const typeShadowFile = join(tempDir, 'pr6-r2-type-shadow.ts');
    writeFileSync(
      typeShadowFile,
      `import type { fetch } from './fake';
type SpreadsheetApp = {};
interface URL { href: string }
type PropertiesService = {};
const PropertiesService = { getScriptProperties: () => null };
const shadowedTopLevel = PropertiesService.getScriptProperties();
export function check(a: fetch, b: SpreadsheetApp, c: URL, d: PropertiesService) {
  fetch('https://example.com');
  SpreadsheetApp['getUi']();
  SpreadsheetApp.getUi();
  const parsed = new URL('https://example.com');
  return [shadowedTopLevel, a, b, c, d, parsed];
}
`,
      'utf8',
    );
    const expectedTypeShadow = [8, 9, 10, 11];
    expect(getOxlintLines(typeShadowOxCfg, typeShadowFile)).toEqual(
      expectedTypeShadow,
    );
    expect(getEslintLines(typeShadowEsCfg, typeShadowFile)).toEqual(
      expectedTypeShadow,
    );
    expect(getBiomeLines(typeShadowBiomeJsCfg, typeShadowFile)).toEqual(
      expectedTypeShadow,
    );

    // 4. User-identity message accuracy (A1): distinguishes trigger creator vs acting user across engines
    const msgCheckFile = join(tempDir, 'pr6-r2-identity-msg.ts');
    writeFileSync(
      msgCheckFile,
      `export function onOpen() {
  return Session.getEffectiveUser().getEmail();
}
`,
      'utf8',
    );
    const idBiomeJsMsgCfg = join(tempDir, 'biome.id-msg.js.json');
    writeFileSync(
      idBiomeJsMsgCfg,
      JSON.stringify({
        linter: { enabled: true, rules: { preset: 'none' } },
        plugins: [
          resolve(
            ROOT,
            'dist',
            'biome',
            'js',
            'no-simple-trigger-user-identity.js',
          ),
        ],
      }),
      'utf8',
    );
    const idBiomeGritMsgCfg = join(tempDir, 'biome.id-msg.grit.json');
    writeFileSync(
      idBiomeGritMsgCfg,
      JSON.stringify({
        linter: { enabled: true, rules: { preset: 'none' } },
        plugins: [
          resolve(
            ROOT,
            'dist',
            'biome',
            'rules',
            'no-simple-trigger-user-identity.grit',
          ),
        ],
      }),
      'utf8',
    );
    const idOxMsgCfg = join(tempDir, 'oxlint.id-msg.json');
    writeFileSync(
      idOxMsgCfg,
      JSON.stringify({
        jsPlugins: [resolve(ROOT, 'dist', 'index.mjs')],
        rules: { [`${PLUGIN_NAME}/no-simple-trigger-user-identity`]: 'warn' },
      }),
      'utf8',
    );

    const oxMsgRes = runCommand(
      OXLINT_BIN,
      ['-c', idOxMsgCfg, msgCheckFile],
      ROOT,
    );
    expect(oxMsgRes.output).toContain(
      "returns the trigger creator's executing account",
    );
    expect(oxMsgRes.output).toContain('for anonymous correlation');
    expect(oxMsgRes.output).toContain('application-verified identity');
    const biomeJsMsgRes = runCommand(
      BIOME_BIN,
      [
        'lint',
        '--config-path',
        idBiomeJsMsgCfg,
        '--reporter=rdjson',
        msgCheckFile,
      ],
      ROOT,
    );
    expect(biomeJsMsgRes.output).toContain(
      "returns the trigger creator's executing account",
    );
    expect(biomeJsMsgRes.output).toContain('for anonymous correlation');
    expect(biomeJsMsgRes.output).toContain('application-verified identity');
    const biomeGritMsgRes = runCommand(
      BIOME_BIN,
      [
        'lint',
        '--config-path',
        idBiomeGritMsgCfg,
        '--reporter=rdjson',
        msgCheckFile,
      ],
      ROOT,
    );
    expect(biomeGritMsgRes.output).toContain(
      "returns the trigger creator's executing account",
    );
    expect(biomeGritMsgRes.output).toContain('for anonymous correlation');
    expect(biomeGritMsgRes.output).toContain('application-verified identity');
  });

  it('detects opt-in illegal google.script.run arguments across all 4 engines and respects shadowing, bracket notation, and expression semantics in ESTree and Biome JS', () => {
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

    const gasRunOxCfg = join(tempDir, 'oxlint.gas-run.json');
    writeFileSync(
      gasRunOxCfg,
      JSON.stringify({
        jsPlugins: [resolve(ROOT, 'dist', 'index.mjs')],
        rules: { [`${PLUGIN_NAME}/no-illegal-gas-run-args`]: 'error' },
      }),
      'utf8',
    );
    const gasRunEsCfg = join(tempDir, 'eslint.gas-run.config.mjs');
    writeFileSync(
      gasRunEsCfg,
      `import gasalarm from '${pluginUrl}';
import tseslint from '${tseslintUrl}';
export default [
  {
    files: ['**/*.ts'],
    languageOptions: { parser: tseslint.parser },
    plugins: { gasalarm },
    rules: { '${PLUGIN_NAME}/no-illegal-gas-run-args': 'error' },
  },
];
`,
      'utf8',
    );
    const gasRunBiomeJsCfg = join(tempDir, 'biome.gas-run.js.json');
    writeFileSync(
      gasRunBiomeJsCfg,
      JSON.stringify({
        linter: { enabled: true, rules: { preset: 'none' } },
        plugins: [
          resolve(ROOT, 'dist', 'biome', 'js', 'no-illegal-gas-run-args.js'),
        ],
      }),
      'utf8',
    );
    const gasRunBiomeGritCfg = join(tempDir, 'biome.gas-run.grit.json');
    writeFileSync(
      gasRunBiomeGritCfg,
      JSON.stringify({
        linter: { enabled: true, rules: { preset: 'none' } },
        plugins: [
          resolve(
            ROOT,
            'dist',
            'biome',
            'rules',
            'no-illegal-gas-run-args.grit',
          ),
        ],
      }),
      'utf8',
    );

    // 1. 4-engine parity cases (Oxlint, ESLint, Biome JS, Biome GritQL)
    const gasRunFourFile = join(tempDir, 'gas-run-four-engine.ts');
    writeFileSync(
      gasRunFourFile,
      `declare const google: any;
export function clientCalls(cond: boolean, items: number[]) {
  google.script.run.save(new Date());
  google.script.run.save(new window.Date());
  google.script.run.save(new globalThis.Date());
  google.script.run.save(() => 'bad');
  google.script.run.save(function named() { return 1; });
  window.google.script.run.withSuccessHandler(() => {}).withFailureHandler(function () {}).withUserObject({ d: new Date(), cb: () => {} }).submit({
    okIso: new Date().toISOString(),
    okTime: new Date().getTime(),
    okStr: String(new Date()),
    okPlus: +new Date(),
    okDiff: new Date().valueOf() - 0,
    okMap: items.map((x) => x * 2),
    okComputedKey: { [new Date().toISOString()]: 'ok' },
    okGetter: { get ts() { return new Date(); } },
    okSetter: { set ts(v: unknown) { void new Date(String(v)); } },
    badNestedDate: new Date(),
    badArrow: () => new Date(),
    badMethod() { return 1; },
    badWrapped: (new Date()) as unknown,
    badCond: cond ? new Date() : null,
    badLogical: cond || new Date(),
    badArray: [1, new Date()],
    badSpread: [...[new Date()]],
  });
  globalThis.google.script.run.withUserObject({ d: new Date() }).ping('ok', 42, { a: [1, null, true] });
  globalThis.google.script.run.save(new Date());
  // Non-value positions must be allowed across all 4 engines
  google.script.run.save(new Date() ? 'ok' : 'also-ok');
  google.script.run.save((() => true) ? 'ok' : 'also-ok');
  google.script.run.save(new Date() && 'ok');
  google.script.run.save((new Date(), 'ok'));
  // Value positions and outer-wrapped calls must still be reported
  google.script.run.save(cond && new Date());
  google.script.run.save(('ok', new Date()));
  const r1 = (google.script.run.save(new Date()), 'after');
  const r2 = google.script.run.save(new Date()) ? 1 : 2;
  const r3 = google.script.run.save(new Date()) && 'after';
  // Object spread sources vs copied values across all 4 engines
  google.script.run.save({ ...new Date(), ...(() => {}) });
  google.script.run.save({ ...(cond ? new Date() : (() => {})) });
  google.script.run.save({ ...{ date: new Date() } });
  google.script.run.save({ ...(cond ? { fn: () => {} } : {}) });
  google.script.run.save({ ...[new Date()] });
  // Parenthesized / TS-wrapped receiver and callee + constructor arg barrier
  class SafeBox { constructor(_value: unknown) {} }
  (google.script.run).save(new Date());
  (google.script.run.save)(new Date());
  ((google.script.run as any).withSuccessHandler(() => {})).save(() => {});
  ((google.script.run).withSuccessHandler)(() => {}).save(new Date());
  (google.script.run.withUserObject)({ d: new Date(), cb: () => {} }).save('ok');
  google.script.run.save(new SafeBox(new Date()));
  google.script.run.save(new SafeBox(() => {}));
  // Inner transparent wrappers on receiver and Date constructor callee
  (google.script).run.save(new Date());
  (google).script.run.save(new Date());
  google.script!.run.save(new Date());
  (window).google.script.run.save(new Date());
  (window.google).script.run.save(new Date());
  (globalThis as any).google.script.run.save(new Date());
  google.script.run.save(new (Date)());
  google.script.run.save(new (Date as any)());
  google.script.run.save(new (window.Date)());
  google.script.run.save(new (window).Date());
  google.script.run.save(new (<any>Date)());
  google.script.run.save(new (SafeBox)(new Date()));
  // Assignment expressions are opaque boundaries across all 4 engines (matches ESTree / Biome JS)
  let assignedDate: unknown;
  let assignedFn: unknown;
  let assignedStr = '';
  google.script.run.save(({ assignedDate = new (Date)() } = {}));
  google.script.run.save(({ assignedFn = () => {} } = {}));
  google.script.run.save(([assignedDate = new Date()] = []));
  google.script.run.save((assignedStr += new Date() as any));
  return [r1, r2, r3, assignedDate, assignedFn, assignedStr];
}
`,
      'utf8',
    );
    const expectedFour = [
      3, 4, 5, 6, 7, 18, 19, 20, 21, 22, 23, 24, 25, 28, 35, 36, 37, 38, 39, 43,
      44, 45, 48, 49, 50, 51, 56, 57, 58, 59, 60, 61, 62, 63, 64, 65, 66,
    ];
    expect(getOxlintLines(gasRunOxCfg, gasRunFourFile)).toEqual(expectedFour);
    expect(getEslintLines(gasRunEsCfg, gasRunFourFile)).toEqual(expectedFour);
    expect(getBiomeLines(gasRunBiomeJsCfg, gasRunFourFile)).toEqual(
      expectedFour,
    );
    expect(getBiomeLines(gasRunBiomeGritCfg, gasRunFourFile)).toEqual(
      expectedFour,
    );

    // 2. 3-engine semantic & expression edge cases (Oxlint, ESLint, Biome JS)
    const gasRunSemanticFile = join(tempDir, 'gas-run-semantic.ts');
    writeFileSync(
      gasRunSemanticFile,
      `type google = unknown;
type Date = string;
export function semanticCases(a: google, b: Date) {
  google.script.run['save'](new Date());
  google['script']['run'].withSuccessHandler(() => {})['submit'](() => {});
  google.script.run.save(new Date() ? 'ok' : 'also-ok');
  google.script.run.save(new Date() && 'ok');
  google.script.run.save((new Date(), 'ok'));
  google.script.run.save(('ok', new Date()));
  return [a, b];
}
export function shadowedGoogle(google: any) {
  google.script.run.save(new Date(), () => {});
}
export function shadowedDate(Date: new () => unknown) {
  google.script.run.save(new Date(), () => {});
}
`,
      'utf8',
    );
    const expectedSemantic = [4, 5, 9, 16];
    expect(getOxlintLines(gasRunOxCfg, gasRunSemanticFile)).toEqual(
      expectedSemantic,
    );
    expect(getEslintLines(gasRunEsCfg, gasRunSemanticFile)).toEqual(
      expectedSemantic,
    );
    expect(getBiomeLines(gasRunBiomeJsCfg, gasRunSemanticFile)).toEqual(
      expectedSemantic,
    );

    // 3. Expanded Issue #13 types: BigInt, Map, Set, RegExp, TypedArrays (4-engine parity)
    const gasRunExpandedFile = join(tempDir, 'gas-run-expanded.ts');
    writeFileSync(
      gasRunExpandedFile,
      `declare const google: any;
export function expandedClientCalls(cond: boolean, xs: number[], buf: ArrayBuffer) {
  // BigInt violations
  google.script.run.save(1n);
  google.script.run.save(-1n);
  google.script.run.save(~1n);
  google.script.run.save(-(-1n));
  google.script.run.save(BigInt(42));
  google.script.run.save(window.BigInt(1));
  google.script.run.save(globalThis.BigInt('2'));
  google.script.run.save(-BigInt(3));
  google.script.run.save({ id: 1n, arr: [2n] });
  google.script.run.save(cond ? 1n : 'ok');
  google.script.run.save(cond || 1n);
  // Map / Set violations
  google.script.run.save(new Map());
  google.script.run.save(new window.Map());
  google.script.run.save(new Set([1, 2]));
  google.script.run.save(new globalThis.Set());
  google.script.run.save({ tags: new Set() });
  google.script.run.save(...[new Set([1])]);
  // RegExp violations
  google.script.run.save(/foo/gi);
  google.script.run.save(new RegExp('foo', 'i'));
  google.script.run.save(RegExp('bar'));
  google.script.run.save(window.RegExp('baz'));
  google.script.run.save(new globalThis.RegExp('qux'));
  google.script.run.save({ pattern: /abc/ });
  // Numeric TypedArray violations
  google.script.run.save(new Uint8Array(4));
  google.script.run.save(new Int32Array([1, 2]));
  google.script.run.save(new Float64Array(2));
  google.script.run.save(new Float16Array(2));
  google.script.run.save(new window.Uint8Array(2));
  google.script.run.save(Uint8Array.from([1, 2]));
  google.script.run.save(Uint8Array.of(1, 2));
  google.script.run.save(globalThis.Float32Array.from([1]));
  google.script.run.save({ bytes: new Uint8Array(buf) });
  google.script.run.save(...[new Uint8Array(2)]);
  // BigInt TypedArray violations (illegal even when spread)
  google.script.run.save(new BigInt64Array([1n]));
  google.script.run.save(new BigUint64Array(2));
  google.script.run.save(BigInt64Array.from([1n]));
  google.script.run.save(BigUint64Array.of(1n));
  google.script.run.save([...new BigInt64Array([1n])]);
  google.script.run.save({ ...new BigInt64Array([1n]) });
  google.script.run.save(...new BigUint64Array([1n]));
  // Valid: array & call spread conversion idioms
  google.script.run.save([...new Set(xs)]);
  google.script.run.save([...new Uint8Array(buf)]);
  google.script.run.save([...new Map([['a', 1]])]);
  google.script.run.save([...Uint8Array.from(xs)]);
  google.script.run.save([...(cond ? new Set(xs) : [2])]);
  google.script.run.save(...new Set(xs));
  google.script.run.save(...new Uint8Array(buf));
  google.script.run.save(...new Map([['a', 1]]));
  // Valid: object spread sources yielding {} or plain numeric properties
  google.script.run.save({ ...new Map(), ...new Set(), .../foo/, ...1n, ...new Uint8Array([1, 2]) });
  // Valid: safe conversions, property accesses, non-BigInt unary, and non-value positions
  google.script.run.save(String(1n));
  google.script.run.save((1n).toString());
  google.script.run.save(Number(BigInt(1)));
  google.script.run.save(Array.from(new Set(xs)));
  google.script.run.save(Object.fromEntries(new Map([['a', 1]])));
  google.script.run.save(Array.from(new Uint8Array(buf)));
  google.script.run.save(/foo/g.source);
  google.script.run.save(/foo/g.test('foo'));
  google.script.run.save(new Map().size);
  google.script.run.save(new Set(xs).has(1));
  google.script.run.save(typeof 1n);
  google.script.run.save(!1n);
  google.script.run.save(-new Date());
  google.script.run.save(1n === 2n);
  google.script.run.save(1n ? 'ok' : 'no');
  google.script.run.save(/foo/ && 'ok');
  google.script.run.save((new Set(), 'ok'));
  // Ensure inner BigInt in new Date(1n) or inner RegExp in new RegExp(/a/) is not double-reported
  google.script.run.save(new Date(1n as any));
  google.script.run.save(new RegExp(/a/));
  google.script.run.save(BigInt(1n));
}
`,
      'utf8',
    );
    const expectedExpanded = [
      4, 5, 6, 7, 8, 9, 10, 11, 12, 12, 13, 14, 16, 17, 18, 19, 20, 21, 23, 24,
      25, 26, 27, 28, 30, 31, 32, 33, 34, 35, 36, 37, 38, 39, 41, 42, 43, 44,
      45, 46, 47, 78, 79, 80,
    ];
    expect(getOxlintLines(gasRunOxCfg, gasRunExpandedFile)).toEqual(
      expectedExpanded,
    );
    expect(getEslintLines(gasRunEsCfg, gasRunExpandedFile)).toEqual(
      expectedExpanded,
    );
    expect(getBiomeLines(gasRunBiomeJsCfg, gasRunExpandedFile)).toEqual(
      expectedExpanded,
    );
    expect(getBiomeLines(gasRunBiomeGritCfg, gasRunExpandedFile)).toEqual(
      expectedExpanded,
    );

    // 4. Expanded 3-engine semantic shadowing & static bracket notation (Oxlint, ESLint, Biome JS)
    const gasRunExpandedSemanticFile = join(
      tempDir,
      'gas-run-expanded-semantic.ts',
    );
    writeFileSync(
      gasRunExpandedSemanticFile,
      `declare const google: any;
type Map = string;
type BigInt = number;
export function expandedSemantic(a: Map, b: BigInt) {
  google.script.run['save'](1n, /foo/, new Set(), new Uint8Array(2));
  google.script.run.save(window['BigInt'](1), globalThis['Uint8Array']['from']([1]));
  google.script.run.save(new Map(), BigInt(1));
  return [a, b];
}
export function shadowedExpanded(
  Map: new () => unknown,
  Set: new () => unknown,
  RegExp: any,
  BigInt: (v: number) => unknown,
  Uint8Array: any,
) {
  google.script.run.save(
    new Map(),
    new Set(),
    new RegExp('a'),
    RegExp('b'),
    BigInt(1),
    -BigInt(2),
    new Uint8Array(4),
    Uint8Array.from([1]),
  );
}
`,
      'utf8',
    );
    const expectedExpandedSemantic = [5, 5, 5, 5, 6, 6, 7, 7];
    expect(getOxlintLines(gasRunOxCfg, gasRunExpandedSemanticFile)).toEqual(
      expectedExpandedSemantic,
    );
    expect(getEslintLines(gasRunEsCfg, gasRunExpandedSemanticFile)).toEqual(
      expectedExpandedSemantic,
    );
    expect(getBiomeLines(gasRunBiomeJsCfg, gasRunExpandedSemanticFile)).toEqual(
      expectedExpandedSemantic,
    );
  });

  it('enforces all 5 presets (recommended, strict, standalone, standalone-strict, client) and severity elevation across Oxlint, ESLint, Biome JS, and Biome GritQL', () => {
    const presetWorkspace = join(tempDir, 'presets-workspace');
    mkdirSync(join(presetWorkspace, 'node_modules', '@ciderjs'), {
      recursive: true,
    });
    symlinkSync(
      ROOT,
      join(presetWorkspace, 'node_modules', '@ciderjs', 'gasalarm'),
      'junction',
    );

    const serverProbe = join(presetWorkspace, 'server-probe.ts');
    writeFileSync(
      serverProbe,
      `const cached = PropertiesService.getScriptProperties().getProperty('k');
export function slow(r: { getValue(): unknown }) {
  for (let i = 0; i < 3; i++) {
    r.getValue();
  }
  return cached;
}
export function onOpen() {
  return Session.getActiveUser().getEmail();
}
export function bound() {
  return SpreadsheetApp.getActiveSpreadsheet();
}
export function leakyLock() {
  LockService.getScriptLock().waitLock(10000);
}
`,
      'utf8',
    );

    const clientProbe = join(presetWorkspace, 'client-probe.ts');
    writeFileSync(
      clientProbe,
      `declare const google: any;
export class ClientWidget {
  #token = 'ok';
  async load() {
    return fetch('/api', { headers: { Authorization: this.#token } });
  }
}
export function send() {
  google.script.run.save(new Date());
  google.script.run.save(() => {});
}
`,
      'utf8',
    );

    type NormDiag = { line: number; severity: 'error' | 'warn' | 'info' };
    type EstreePresetKey =
      'recommended' | 'strict' | 'standalone' | 'standaloneStrict' | 'client';
    const sortDiags = (list: NormDiag[]): NormDiag[] =>
      [...list].sort(
        (a, b) => a.line - b.line || a.severity.localeCompare(b.severity),
      );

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

    const runOxlintPreset = (
      presetName: EstreePresetKey,
      filePath: string,
    ): NormDiag[] => {
      const cfgPath = join(presetWorkspace, `oxlint.${presetName}.config.mjs`);
      writeFileSync(
        cfgPath,
        `import gasalarm from '${pluginUrl}';
export default {
  categories: { correctness: 'off' },
  jsPlugins: ['${resolve(ROOT, 'dist', 'index.mjs').replaceAll('\\', '\\\\')}'],
  rules: gasalarm.configs.${presetName}.rules,
};
`,
        'utf8',
      );
      const res = runCommand(
        OXLINT_BIN,
        ['-c', cfgPath, '--format=json', filePath],
        presetWorkspace,
      );
      const parsed = JSON.parse(res.stdout) as {
        diagnostics: Array<{
          code?: string;
          severity?: string;
          labels?: Array<{ span?: { line?: number } }>;
        }>;
      };
      return sortDiags(
        parsed.diagnostics
          .filter((d) => d.code?.includes(PLUGIN_NAME))
          .map((d) => ({
            line: d.labels?.[0]?.span?.line ?? 0,
            severity: d.severity === 'warning' ? 'warn' : 'error',
          })),
      );
    };

    const runEslintPreset = (
      presetName: EstreePresetKey,
      filePath: string,
    ): NormDiag[] => {
      const cfgPath = join(presetWorkspace, `eslint.${presetName}.config.mjs`);
      writeFileSync(
        cfgPath,
        `import gasalarm from '${pluginUrl}';
import tseslint from '${tseslintUrl}';
export default [
  {
    files: ['**/*.ts'],
    languageOptions: { parser: tseslint.parser },
    plugins: { gasalarm },
    rules: gasalarm.configs.${presetName}.rules,
  },
];
`,
        'utf8',
      );
      const res = runCommand(
        ESLINT_BIN,
        ['-c', cfgPath, '--format', 'json', filePath],
        presetWorkspace,
      );
      const parsed = JSON.parse(res.stdout) as Array<{
        messages: Array<{
          ruleId: string | null;
          line: number;
          severity: number;
        }>;
      }>;
      return sortDiags(
        parsed.flatMap((file) =>
          file.messages
            .filter((m) => m.ruleId?.startsWith(`${PLUGIN_NAME}/`))
            .map((m) => ({
              line: m.line,
              severity: m.severity === 2 ? 'error' : 'warn',
            })),
        ),
      );
    };

    const runBiomePreset = (
      specifier: string,
      filePath: string,
      mode: 'plugin' | 'extends' = 'plugin',
    ): NormDiag[] => {
      const safeName = specifier.replace(/[^a-z0-9]/gi, '_');
      const cfgPath = join(presetWorkspace, `biome.${mode}.${safeName}.json`);
      const cfg =
        mode === 'plugin'
          ? {
              root: true,
              linter: { enabled: true, rules: { preset: 'none' } },
              plugins: [specifier],
            }
          : {
              root: true,
              extends: [specifier],
              linter: { enabled: true, rules: { preset: 'none' } },
            };
      writeFileSync(cfgPath, JSON.stringify(cfg, null, 2), 'utf8');
      const res = runCommand(
        BIOME_BIN,
        ['lint', '--config-path', cfgPath, '--reporter=rdjson', filePath],
        presetWorkspace,
      );
      const parsed = JSON.parse(res.stdout) as {
        diagnostics: Array<{
          severity?: string;
          location?: { range?: { start?: { line?: number } } };
        }>;
      };
      return sortDiags(
        parsed.diagnostics.map((d) => ({
          line: d.location?.range?.start?.line ?? 0,
          severity:
            d.severity === 'ERROR'
              ? 'error'
              : d.severity === 'WARNING'
                ? 'warn'
                : 'info',
        })),
      );
    };

    // 1. recommended: L1 (warn), L4 (warn), L15 (warn); Biome also emits L9 (info)
    const expectedRecommendedEstree: NormDiag[] = [
      { line: 1, severity: 'warn' },
      { line: 4, severity: 'warn' },
      { line: 15, severity: 'warn' },
    ];
    const expectedRecommendedBiome: NormDiag[] = [
      { line: 1, severity: 'warn' },
      { line: 4, severity: 'warn' },
      { line: 9, severity: 'info' },
      { line: 15, severity: 'warn' },
    ];
    expect(runOxlintPreset('recommended', serverProbe)).toEqual(
      expectedRecommendedEstree,
    );
    expect(runEslintPreset('recommended', serverProbe)).toEqual(
      expectedRecommendedEstree,
    );
    expect(
      runBiomePreset('@ciderjs/gasalarm/presets/recommended', serverProbe),
    ).toEqual(expectedRecommendedBiome);
    expect(
      runBiomePreset('@ciderjs/gasalarm/presets/recommended-grit', serverProbe),
    ).toEqual(expectedRecommendedBiome);

    // 2. strict: L1 (error), L4 (error), L9 (warn), L15 (error) — identical across all 4 engines!
    const expectedStrict: NormDiag[] = [
      { line: 1, severity: 'error' },
      { line: 4, severity: 'error' },
      { line: 9, severity: 'warn' },
      { line: 15, severity: 'error' },
    ];
    expect(runOxlintPreset('strict', serverProbe)).toEqual(expectedStrict);
    expect(runEslintPreset('strict', serverProbe)).toEqual(expectedStrict);
    expect(
      runBiomePreset('@ciderjs/gasalarm/presets/strict', serverProbe),
    ).toEqual(expectedStrict);
    expect(
      runBiomePreset('@ciderjs/gasalarm/presets/strict-grit', serverProbe),
    ).toEqual(expectedStrict);
    expect(
      runBiomePreset(
        '@ciderjs/gasalarm/configs/strict',
        serverProbe,
        'extends',
      ),
    ).toEqual(expectedStrict);

    // 3. standalone: recommended + L12 no-container-bound-api (error)
    const expectedStandaloneEstree: NormDiag[] = [
      { line: 1, severity: 'warn' },
      { line: 4, severity: 'warn' },
      { line: 12, severity: 'error' },
      { line: 15, severity: 'warn' },
    ];
    const expectedStandaloneBiome: NormDiag[] = [
      { line: 1, severity: 'warn' },
      { line: 4, severity: 'warn' },
      { line: 9, severity: 'info' },
      { line: 12, severity: 'error' },
      { line: 15, severity: 'warn' },
    ];
    expect(runOxlintPreset('standalone', serverProbe)).toEqual(
      expectedStandaloneEstree,
    );
    expect(runEslintPreset('standalone', serverProbe)).toEqual(
      expectedStandaloneEstree,
    );
    expect(
      runBiomePreset('@ciderjs/gasalarm/presets/standalone', serverProbe),
    ).toEqual(expectedStandaloneBiome);
    expect(
      runBiomePreset('@ciderjs/gasalarm/presets/standalone-grit', serverProbe),
    ).toEqual(expectedStandaloneBiome);
    expect(
      runBiomePreset(
        '@ciderjs/gasalarm/configs/standalone',
        serverProbe,
        'extends',
      ),
    ).toEqual(expectedStandaloneBiome);

    // 4. standalone-strict (ESTree: standaloneStrict): strict + L12 no-container-bound-api (error)
    const expectedStandaloneStrict: NormDiag[] = [
      { line: 1, severity: 'error' },
      { line: 4, severity: 'error' },
      { line: 9, severity: 'warn' },
      { line: 12, severity: 'error' },
      { line: 15, severity: 'error' },
    ];
    expect(runOxlintPreset('standaloneStrict', serverProbe)).toEqual(
      expectedStandaloneStrict,
    );
    expect(runEslintPreset('standaloneStrict', serverProbe)).toEqual(
      expectedStandaloneStrict,
    );
    expect(
      runBiomePreset(
        '@ciderjs/gasalarm/presets/standalone-strict',
        serverProbe,
      ),
    ).toEqual(expectedStandaloneStrict);
    expect(
      runBiomePreset(
        '@ciderjs/gasalarm/presets/standalone-strict-grit',
        serverProbe,
      ),
    ).toEqual(expectedStandaloneStrict);
    expect(
      runBiomePreset(
        '@ciderjs/gasalarm/configs/standalone-strict',
        serverProbe,
        'extends',
      ),
    ).toEqual(expectedStandaloneStrict);

    // 5. client: allows browser APIs (#token, fetch) and catches L9 + L10 (error) across all 4 engines
    const expectedClient: NormDiag[] = [
      { line: 9, severity: 'error' },
      { line: 10, severity: 'error' },
    ];
    expect(runOxlintPreset('client', clientProbe)).toEqual(expectedClient);
    expect(runEslintPreset('client', clientProbe)).toEqual(expectedClient);
    expect(
      runBiomePreset('@ciderjs/gasalarm/presets/client', clientProbe),
    ).toEqual(expectedClient);
    expect(
      runBiomePreset('@ciderjs/gasalarm/presets/client-grit', clientProbe),
    ).toEqual(expectedClient);
    expect(
      runBiomePreset(
        '@ciderjs/gasalarm/configs/client',
        clientProbe,
        'extends',
      ),
    ).toEqual(expectedClient);
  });

  it('detects all 5 added modern Web standard globals across all 4 engines and ignores type annotations, type queries, import type, and shadowing', () => {
    const modernFourFile = join(tempDir, 'modern-web-globals.ts');
    writeFileSync(
      modernFourFile,
      `import type { Headers, Request, Response, AbortSignal } from './fake-types.js';

type MyHeaders = Headers;
type MyResponse = Response;
type HeaderCtor = typeof Headers;
type CloneFn = typeof structuredClone;

export function modernBad(
  h: MyHeaders,
  req: Request,
  res: MyResponse,
  sig: AbortSignal,
  hc: HeaderCtor,
  cf: CloneFn,
  obj: Record<string, unknown>,
) {
  const safeCheck = typeof structuredClone;
  const cloned = structuredClone(obj);
  const timeout = AbortSignal.timeout(1000);
  const aborted = AbortSignal.abort();
  const hdrs = new Headers();
  const r = new Request('https://example.com');
  const resp = new Response('ok');
  const jsonResp = Response.json({ ok: true });
  const ctrl = new AbortController();
  queueMicrotask(() => {});
  return [h, req, res, sig, hc, cf, safeCheck, cloned, timeout, aborted, hdrs, r, resp, jsonResp, ctrl];
}
`,
      'utf8',
    );
    const expectedFour = [18, 19, 20, 21, 22, 23, 24, 25, 26];
    expect(getOxlintLines(oxlintConfigPath, modernFourFile)).toEqual(
      expectedFour,
    );
    expect(getEslintLines(eslintConfigPath, modernFourFile)).toEqual(
      expectedFour,
    );
    expect(getBiomeLines(biomeJsConfigPath, modernFourFile)).toEqual(
      expectedFour,
    );
    expect(getBiomeLines(biomeGritConfigPath, modernFourFile)).toEqual(
      expectedFour,
    );

    // 3-engine semantic checks (Oxlint, ESLint, Biome JS): bare value refs & local shadowing
    const modernSemanticFile = join(tempDir, 'modern-web-semantic.ts');
    writeFileSync(
      modernSemanticFile,
      `export function bareRefs() {
  const H = Headers;
  const Req = Request;
  const Res = Response;
  const Sig = AbortSignal;
  const Clone = structuredClone;
  return [H, Req, Res, Sig, Clone];
}
export function shadowed(
  Headers: new () => unknown,
  Request: new () => unknown,
  Response: new () => unknown,
  AbortSignal: { timeout(ms: number): unknown },
  structuredClone: (v: unknown) => unknown,
) {
  return [new Headers(), new Request(), new Response(), AbortSignal.timeout(10), structuredClone({})];
}
`,
      'utf8',
    );
    const expectedSemantic = [2, 3, 4, 5, 6];
    expect(getOxlintLines(oxlintConfigPath, modernSemanticFile)).toEqual(
      expectedSemantic,
    );
    expect(getEslintLines(eslintConfigPath, modernSemanticFile)).toEqual(
      expectedSemantic,
    );
    expect(getBiomeLines(biomeJsConfigPath, modernSemanticFile)).toEqual(
      expectedSemantic,
    );
  });

  it('supports allow and additionalCalls options on ESTree rules across Oxlint and ESLint', () => {
    const optFile = join(tempDir, 'estree-options.ts');
    writeFileSync(
      optFile,
      `declare function setValue(v: unknown): void;
declare function mySlowApi(): void;
declare function myCustomSlow(): void;
export function checkOptions(sheet: {
  getValue(): unknown;
  setValue(v: unknown): void;
  mySlowApi(): void;
  myCustomSlow(): void;
}) {
  fetch('https://example.com');
  globalThis.fetch('https://example.com');
  structuredClone({ a: 1 });
  const u = new URL('https://example.com');
  for (let i = 0; i < 3; i++) {
    sheet.getValue();
    setValue(i);
    sheet.setValue(i);
    sheet.mySlowApi();
    sheet.myCustomSlow();
    mySlowApi();
    myCustomSlow();
  }
  return u;
}
`,
      'utf8',
    );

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

    const rulesConfig = {
      [`${PLUGIN_NAME}/no-unsupported-globals`]: [
        'error',
        { allow: ['fetch', 'structuredClone'] },
      ],
      [`${PLUGIN_NAME}/no-api-in-loop`]: [
        'warn',
        {
          allow: ['getValue'],
          additionalCalls: [
            'mySlowApi',
            {
              name: 'myCustomSlow',
              suggestion: 'Batch custom calls outside the loop.',
            },
          ],
        },
      ],
    };

    const oxOptCfg = join(tempDir, 'oxlint.options.json');
    writeFileSync(
      oxOptCfg,
      JSON.stringify({
        categories: { correctness: 'off' },
        jsPlugins: [resolve(ROOT, 'dist', 'index.mjs')],
        rules: rulesConfig,
      }),
      'utf8',
    );
    const oxRes = runCommand(
      OXLINT_BIN,
      ['-c', oxOptCfg, '--format=json', optFile],
      ROOT,
    );
    const oxDiags = (
      JSON.parse(oxRes.stdout) as {
        diagnostics: Array<{
          code?: string;
          message: string;
          labels?: Array<{ span?: { line?: number } }>;
        }>;
      }
    ).diagnostics.filter((d) => d.code?.includes(PLUGIN_NAME));

    expect(oxDiags.map((d) => d.labels?.[0]?.span?.line)).toEqual([
      13, 17, 18, 19, 20, 21,
    ]);
    expect(oxDiags[3]?.message).toContain(
      'Batch custom calls outside the loop.',
    );
    expect(oxDiags[5]?.message).toContain(
      'Batch custom calls outside the loop.',
    );

    const esOptCfg = join(tempDir, 'eslint.options.config.mjs');
    writeFileSync(
      esOptCfg,
      `import gasalarm from '${pluginUrl}';
import tseslint from '${tseslintUrl}';
export default [
  {
    files: ['**/*.ts'],
    languageOptions: { parser: tseslint.parser },
    plugins: { gasalarm },
    rules: ${JSON.stringify(rulesConfig)},
  },
];
`,
      'utf8',
    );
    const esRes = runCommand(
      ESLINT_BIN,
      ['-c', esOptCfg, '--format', 'json', optFile],
      tempDir,
    );
    const esMsgs = (
      JSON.parse(esRes.stdout) as Array<{
        messages: Array<{
          ruleId: string | null;
          line: number;
          message: string;
        }>;
      }>
    ).flatMap((f) =>
      f.messages.filter((m) => m.ruleId?.startsWith(`${PLUGIN_NAME}/`)),
    );

    expect(esMsgs.map((m) => m.line)).toEqual([13, 17, 18, 19, 20, 21]);
    expect(esMsgs[3]?.message).toContain(
      'Batch custom calls outside the loop.',
    );
    expect(esMsgs[5]?.message).toContain(
      'Batch custom calls outside the loop.',
    );
  });

  it('provides manual ESTree replacement suggestions with call-shape and target-shadowing guards across Oxlint and ESLint', () => {
    const inputCode = `export function suggestionsDemo(
  url: string,
  text: string,
  b64: string,
  obj: Record<string, unknown>,
  extra: string[],
) {
  const a = fetch(url);
  const b = btoa(text);
  const c = atob(b64);
  const d = crypto.randomUUID();
  const e = structuredClone(obj);
  const f = performance.now();
  const g = globalThis.fetch(url);
  const h = globalThis.crypto.randomUUID();
  const i = structuredClone((1, obj));
  // Unsafe / non-single-arg / shorthand forms must NOT emit suggestions
  const n1 = structuredClone(obj, { transfer: [] });
  const n2 = atob(...extra);
  const n3 = crypto.subtle;
  const n4 = crypto?.randomUUID();
  const n5 = performance.now?.();
  const n6 = atob;
  const n7 = { fetch, btoa };
  const n8 = fetch(url, { method: 'POST', body: text });
  const n9 = fetch(...extra);
  const n10 = fetch?.(url);
  const n11 = btoa?.(text);
  return [a, b, c, d, e, f, g, h, i, n1, n2, n3, n4, n5, n6, n7, n8, n9, n10, n11];
}
export function shadowedTargetGlobals(
  UrlFetchApp: unknown,
  Utilities: unknown,
  JSON: unknown,
  Date: unknown,
  url: string,
  text: string,
  b64: string,
  obj: Record<string, unknown>,
) {
  const s1 = fetch(url);
  const s2 = globalThis.fetch(url);
  const s3 = btoa(text);
  const s4 = atob(b64);
  const s5 = crypto.randomUUID();
  const s6 = structuredClone(obj);
  const s7 = performance.now();
  return [UrlFetchApp, Utilities, JSON, Date, s1, s2, s3, s4, s5, s6, s7];
}
`;
    const expectedTransformed = `export function suggestionsDemo(
  url: string,
  text: string,
  b64: string,
  obj: Record<string, unknown>,
  extra: string[],
) {
  const a = UrlFetchApp.fetch(url);
  const b = Utilities.base64Encode(text);
  const c = Utilities.newBlob(Utilities.base64Decode(b64)).getDataAsString();
  const d = Utilities.getUuid();
  const e = JSON.parse(JSON.stringify(obj));
  const f = Date.now();
  const g = UrlFetchApp.fetch(url);
  const h = Utilities.getUuid();
  const i = JSON.parse(JSON.stringify((1, obj)));
  // Unsafe / non-single-arg / shorthand forms must NOT emit suggestions
  const n1 = structuredClone(obj, { transfer: [] });
  const n2 = atob(...extra);
  const n3 = crypto.subtle;
  const n4 = crypto?.randomUUID();
  const n5 = performance.now?.();
  const n6 = atob;
  const n7 = { fetch, btoa };
  const n8 = fetch(url, { method: 'POST', body: text });
  const n9 = fetch(...extra);
  const n10 = fetch?.(url);
  const n11 = btoa?.(text);
  return [a, b, c, d, e, f, g, h, i, n1, n2, n3, n4, n5, n6, n7, n8, n9, n10, n11];
}
export function shadowedTargetGlobals(
  UrlFetchApp: unknown,
  Utilities: unknown,
  JSON: unknown,
  Date: unknown,
  url: string,
  text: string,
  b64: string,
  obj: Record<string, unknown>,
) {
  const s1 = fetch(url);
  const s2 = globalThis.fetch(url);
  const s3 = btoa(text);
  const s4 = atob(b64);
  const s5 = crypto.randomUUID();
  const s6 = structuredClone(obj);
  const s7 = performance.now();
  return [UrlFetchApp, Utilities, JSON, Date, s1, s2, s3, s4, s5, s6, s7];
}
`;

    // 1. ESLint: inspect suggestions metadata + apply fixes to verify exact output
    const esSugFile = join(tempDir, 'suggestions-eslint.ts');
    writeFileSync(esSugFile, inputCode, 'utf8');
    const esRes = runCommand(
      ESLINT_BIN,
      ['-c', eslintConfigPath, '--format', 'json', esSugFile],
      tempDir,
    );
    const esMsgs = (
      JSON.parse(esRes.stdout) as Array<{
        messages: Array<{
          ruleId: string | null;
          line: number;
          suggestions?: Array<{
            messageId: string;
            desc: string;
            fix: { range: [number, number]; text: string };
          }>;
        }>;
      }>
    ).flatMap((f) =>
      f.messages.filter(
        (m) => m.ruleId === `${PLUGIN_NAME}/no-unsupported-globals`,
      ),
    );

    const byLine = new Map<
      number,
      Array<{
        messageId: string;
        desc: string;
        fix: { range: [number, number]; text: string };
      }>
    >();
    for (const m of esMsgs) {
      const existing = byLine.get(m.line) ?? [];
      existing.push(...(m.suggestions ?? []));
      byLine.set(m.line, existing);
    }
    expect(byLine.get(8)?.[0]?.messageId).toBe('suggestUrlFetchApp');
    expect(byLine.get(9)?.[0]?.messageId).toBe('suggestBase64Encode');
    expect(byLine.get(10)?.[0]?.messageId).toBe('suggestBase64Decode');
    expect(byLine.get(10)?.[0]?.desc).toContain('UTF-8');
    expect(byLine.get(11)?.[0]?.messageId).toBe('suggestGetUuid');
    expect(byLine.get(12)?.[0]?.messageId).toBe('suggestJsonDeepClone');
    expect(byLine.get(13)?.[0]?.messageId).toBe('suggestDateNow');
    expect(byLine.get(14)?.[0]?.messageId).toBe('suggestUrlFetchApp');
    expect(byLine.get(15)?.[0]?.messageId).toBe('suggestGetUuid');
    expect(byLine.get(16)?.[0]?.messageId).toBe('suggestJsonDeepClone');
    // Lines 18-28 (unsafe/shorthand/multi-arg) and 41-47 (shadowed targets) must emit diagnostics with zero suggestions
    for (const noSugLine of [
      18, 19, 20, 21, 22, 23, 24, 25, 26, 27, 28, 41, 42, 43, 44, 45, 46, 47,
    ]) {
      expect(
        byLine.has(noSugLine),
        `Expected diagnostic on line ${noSugLine}`,
      ).toBe(true);
      expect(byLine.get(noSugLine)).toEqual([]);
    }

    // Apply all ESLint suggestion fixes in reverse offset order and verify exact output
    const fixes = esMsgs
      .flatMap((m) => m.suggestions ?? [])
      .map((s) => s.fix)
      .sort((a, b) => b.range[0] - a.range[0]);
    let appliedEslint = inputCode;
    for (const fix of fixes) {
      appliedEslint =
        appliedEslint.slice(0, fix.range[0]) +
        fix.text +
        appliedEslint.slice(fix.range[1]);
    }
    expect(appliedEslint).toBe(expectedTransformed);

    // 2. Oxlint: verify `--fix-suggestions` produces the identical transformed code
    const oxSugFile = join(tempDir, 'suggestions-oxlint.ts');
    writeFileSync(oxSugFile, inputCode, 'utf8');
    runCommand(
      OXLINT_BIN,
      ['-c', oxlintConfigPath, '--fix-suggestions', oxSugFile],
      ROOT,
    );
    expect(readFileSync(oxSugFile, 'utf8')).toBe(expectedTransformed);
  });

  describe('playground/fullstack directory-scoped integration', () => {
    const PLAYGROUND_CORE_RULES = [
      'no-unsupported-globals',
      'no-node-builtins',
      'no-private-fields',
      'no-static-class-fields',
      'no-async-trigger',
      'no-api-in-loop',
    ] as const;

    it('Oxlint overrides allow browser APIs in src/client, catch GAS violations in src/server + src/shared, and catch client google.script.run violations', () => {
      const okRes = runCommand(
        OXLINT_BIN,
        [
          '-c',
          'oxlint.config.ts',
          '--format=json',
          'src/client/app.ts',
          'src/server/valid.ts',
          'src/shared/valid.ts',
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
      for (const rule of PLAYGROUND_CORE_RULES) {
        expect(Array.from(codes).some((c) => c.includes(rule))).toBe(true);
      }

      const sharedBadRes = runCommand(
        OXLINT_BIN,
        ['-c', 'oxlint.config.ts', '--format=json', 'src/shared/invalid.ts'],
        PLAYGROUND_DIR,
      );
      expect(sharedBadRes.status).not.toBe(0);
      const sharedParsed = JSON.parse(sharedBadRes.output) as {
        diagnostics: Array<{ code: string }>;
      };
      expect(
        sharedParsed.diagnostics.some((d) =>
          d.code.includes('no-unsupported-globals'),
        ),
      ).toBe(true);

      const clientBadRes = runCommand(
        OXLINT_BIN,
        ['-c', 'oxlint.config.ts', '--format=json', 'src/client/invalid.ts'],
        PLAYGROUND_DIR,
      );
      expect(clientBadRes.status).not.toBe(0);
      const clientParsed = JSON.parse(clientBadRes.output) as {
        diagnostics: Array<{ code: string }>;
      };
      expect(
        clientParsed.diagnostics.filter((d) =>
          d.code.includes('no-illegal-gas-run-args'),
        ),
      ).toHaveLength(2);
    });

    it('Biome manifest JS presets with includes allow valid files and catch server, shared, and client violations', () => {
      const okRes = runCommand(
        BIOME_BIN,
        [
          'lint',
          '--config-path',
          'biome.json',
          'src/client/app.ts',
          'src/server/valid.ts',
          'src/shared/valid.ts',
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

      const sharedBadRes = runCommand(
        BIOME_BIN,
        ['lint', '--config-path', 'biome.json', 'src/shared/invalid.ts'],
        PLAYGROUND_DIR,
      );
      expect(sharedBadRes.status).not.toBe(0);
      expect(sharedBadRes.output).toContain("Global 'URL' is unavailable");

      const clientBadRes = runCommand(
        BIOME_BIN,
        ['lint', '--config-path', 'biome.json', 'src/client/invalid.ts'],
        PLAYGROUND_DIR,
      );
      expect(clientBadRes.status).not.toBe(0);
      expect(clientBadRes.output).toContain(
        "Passing a 'Date' instance to 'google.script.run'",
      );
      expect(clientBadRes.output).toContain(
        "Passing a function or method to 'google.script.run'",
      );
    });

    it('Biome manifest GritQL fallback presets (recommended-grit + client-grit) allow valid files and catch server, shared, and client violations', () => {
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
                includes: ['src/server/**', 'src/shared/**'],
              },
              {
                path: '@ciderjs/gasalarm/presets/client-grit',
                includes: ['src/client/**'],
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
          'src/shared/valid.ts',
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

      const sharedBadRes = runCommand(
        BIOME_BIN,
        ['lint', '--config-path', 'biome.json', 'src/shared/invalid.ts'],
        gritWorkspace,
      );
      expect(sharedBadRes.status).not.toBe(0);
      expect(sharedBadRes.output).toContain("Global 'URL' is unavailable");

      const clientBadRes = runCommand(
        BIOME_BIN,
        ['lint', '--config-path', 'biome.json', 'src/client/invalid.ts'],
        gritWorkspace,
      );
      expect(clientBadRes.status).not.toBe(0);
      expect(clientBadRes.output).toContain(
        "Passing a 'Date' instance to 'google.script.run'",
      );
      expect(clientBadRes.output).toContain(
        "Passing a function or method to 'google.script.run'",
      );
    });

    it('ESLint flat config allows valid files and catches server, shared, and client violations', () => {
      const okRes = runCommand(
        ESLINT_BIN,
        [
          '--format',
          'json',
          'src/client/app.ts',
          'src/server/valid.ts',
          'src/shared/valid.ts',
        ],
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
      for (const rule of PLAYGROUND_CORE_RULES) {
        expect(
          ruleIds.has(`${PLUGIN_NAME}/${rule}`),
          `Expected ESLint to report ${PLUGIN_NAME}/${rule}, got: ${Array.from(ruleIds).join(', ')}`,
        ).toBe(true);
      }

      const sharedBadRes = runCommand(
        ESLINT_BIN,
        ['--format', 'json', 'src/shared/invalid.ts'],
        PLAYGROUND_DIR,
      );
      expect(sharedBadRes.status).not.toBe(0);
      const sharedParsed = JSON.parse(sharedBadRes.output) as Array<{
        messages: Array<{ ruleId: string | null }>;
      }>;
      expect(
        sharedParsed.some((file) =>
          file.messages.some(
            (m) => m.ruleId === `${PLUGIN_NAME}/no-unsupported-globals`,
          ),
        ),
      ).toBe(true);

      const clientBadRes = runCommand(
        ESLINT_BIN,
        ['--format', 'json', 'src/client/invalid.ts'],
        PLAYGROUND_DIR,
      );
      expect(clientBadRes.status).not.toBe(0);
      const clientParsed = JSON.parse(clientBadRes.output) as Array<{
        messages: Array<{ ruleId: string | null }>;
      }>;
      expect(
        clientParsed.flatMap((file) =>
          file.messages.filter(
            (m) => m.ruleId === `${PLUGIN_NAME}/no-illegal-gas-run-args`,
          ),
        ),
      ).toHaveLength(2);
    });
  });

  it('detects all loop forms (for...of/in with const/let/var, single-statement, for await, array callbacks, computed member names) and ignores non-direct/nested functions across all 4 engines', () => {
    const loopFile = join(tempDir, 'loop-forms.ts');
    writeFileSync(
      loopFile,
      `declare function mk(fn: () => unknown): (x: string) => unknown;
declare function getArr(fn: () => unknown): string[];
export async function allLoopForms(
  r: { getValue(): unknown; setFormula(v: string): void; getBackground(): string },
  xs: string[],
  obj: Record<string, string>,
) {
  for (let i = 0; i < xs.length; i++) r.getValue();
  for (const x of xs) {
    r.setFormula(x);
  }
  for (let x of xs) r.getValue();
  for (var x of xs) {
    r.getValue();
  }
  for await (const x of xs as unknown as AsyncIterable<string>) {
    r.setFormula(x);
  }
  for (const k in obj) {
    r.getBackground();
    void k;
  }
  for (let k in obj) r.getValue();
  for (var k in obj) {
    r.getValue();
    void k;
  }
  while (xs.length > 0) r.getValue();
  do r.getValue(); while (false);
  xs.forEach(() => r.getValue());
  xs.map((() => r.getValue()));
  xs.map(((function () { return r.getValue(); })));
  xs.reduce((acc, x) => {
    r.setFormula(x);
    return acc;
  }, 0);
  // Computed method/getter/setter names evaluate per iteration and must be reported
  for (const x of xs) {
    const computedObj = {
      [String(r.getValue())]() {},
      get [String(r.getValue())]() { return x; },
      set [String(r.getValue())](_v: string) {},
      method(p = r.getValue()) { return [p, r.getValue()]; },
      nested() { return { [String(r.getValue())]() {} }; },
    };
    class ComputedClass {
      [String(r.getValue())]() {}
      get [String(r.getValue())]() { return x; }
      set [String(r.getValue())](_v: string) {}
      method(p = r.getValue()) { return [p, r.getValue()]; }
    }
    void [computedObj, ComputedClass];
  }
  xs.forEach(() => {
    const cbComputed = {
      [String(r.getValue())]() {},
      method() { return r.getValue(); },
    };
    void cbComputed;
  });
  // Non-direct arguments / receiver callbacks / nested functions must NOT be reported
  xs.map(mk(() => r.getValue()));
  xs.map(
    mk(() => r.getValue()),
    () => r.getValue(),
  );
  getArr(() => r.getValue()).map((x) => x);
  r.getValue();
  for (const x of xs) {
    const deferred = () => r.getValue();
    function helper() {
      return r.getValue();
    }
    void [x, deferred, helper];
  }
  xs.forEach(() => {
    const nested = () => r.getValue();
    void nested;
  });
}
`,
      'utf8',
    );
    const expectedLoopLines = [
      8, 10, 12, 14, 17, 20, 23, 25, 28, 29, 30, 31, 32, 34, 40, 41, 42, 47, 48,
      49, 56, 65,
    ];
    expect(getOxlintLines(oxlintConfigPath, loopFile)).toEqual(
      expectedLoopLines,
    );
    expect(getEslintLines(eslintConfigPath, loopFile)).toEqual(
      expectedLoopLines,
    );
    expect(getBiomeLines(biomeJsConfigPath, loopFile)).toEqual(
      expectedLoopLines,
    );
    expect(getBiomeLines(biomeGritConfigPath, loopFile)).toEqual(
      expectedLoopLines,
    );
  });

  it('reports shorthand object property { fetch } once and ignores destructuring bindings across Oxlint, ESLint, and Biome JS', () => {
    const shorthandFile = join(tempDir, 'shorthand-fetch.ts');
    writeFileSync(
      shorthandFile,
      `export function exportShorthand() {
  return { fetch };
}
export function destructuredVar(obj: { fetch: unknown; a?: unknown }) {
  const { fetch } = obj;
  const { a: setTimeout } = obj;
  return [fetch, setTimeout];
}
export function destructuredParam({ fetch }: { fetch: unknown }) {
  return fetch;
}
export function destructuredDefault(obj: { a?: unknown }) {
  const { a = fetch } = obj;
  return a;
}
`,
      'utf8',
    );
    const expectedLines = [2, 13];
    expect(getOxlintLines(oxlintConfigPath, shorthandFile)).toEqual(
      expectedLines,
    );
    expect(getEslintLines(eslintConfigPath, shorthandFile)).toEqual(
      expectedLines,
    );
    expect(getBiomeLines(biomeJsConfigPath, shorthandFile)).toEqual(
      expectedLines,
    );
  });

  it('supports Biome local suppression (// biome-ignore lint/plugin:) and combining presets/strict with no-container-bound-api without duplicate diagnostics', () => {
    const biomeWorkspace = join(tempDir, 'biome-recipes');
    mkdirSync(join(biomeWorkspace, 'node_modules', '@ciderjs'), {
      recursive: true,
    });
    symlinkSync(
      ROOT,
      join(biomeWorkspace, 'node_modules', '@ciderjs', 'gasalarm'),
      'junction',
    );

    // 1. // biome-ignore lint/plugin: suppresses both Biome JS and GritQL plugin diagnostics
    const suppressFile = join(biomeWorkspace, 'suppress.ts');
    writeFileSync(
      suppressFile,
      `export function scanSheets(ss: { getSheets(): Array<{ getRange(r: number, c: number): { getValue(): unknown; setValue(v: string): void } }> }) {
  for (const sheet of ss.getSheets()) {
    // biome-ignore lint/plugin: intentional cross-sheet A1 marker scan
    sheet.getRange(1, 1).getValue();
    sheet.getRange(1, 1).setValue('ok');
  }
}
`,
      'utf8',
    );

    for (const [preset, ruleId] of [
      ['recommended', '@ciderjs/gasalarm/no-api-in-loop'],
      ['recommended-grit', '@ciderjs/gasalarm/no-api-in-loop-grit'],
    ] as const) {
      const cfg = join(biomeWorkspace, `biome.${preset}.json`);
      writeFileSync(
        cfg,
        JSON.stringify({
          linter: { enabled: true, rules: { preset: 'none' } },
          plugins: [`@ciderjs/gasalarm/presets/${preset}`],
        }),
        'utf8',
      );
      expect(getBiomeLines(cfg, suppressFile)).toEqual([5]);

      // 1b. Per-rule suppression (// biome-ignore lint/plugin/@ciderjs/gasalarm/<rule>:)
      // suppresses only the targeted rule while keeping other plugin rules active on the same line
      const perRuleFile = join(biomeWorkspace, `suppress-${preset}.ts`);
      writeFileSync(
        perRuleFile,
        `export function scanSheets(ss: { getSheets(): Array<{ getRange(r: number, c: number): { getValue(): unknown } }> }) {
  for (const sheet of ss.getSheets()) {
    // biome-ignore lint/plugin/${ruleId}: intentional cross-sheet A1 marker scan
    fetch(String(sheet.getRange(1, 1).getValue()));
  }
}
`,
        'utf8',
      );
      const perRuleRes = runCommand(
        BIOME_BIN,
        ['lint', '--config-path', cfg, '--reporter=rdjson', perRuleFile],
        biomeWorkspace,
      );
      expect(perRuleRes.status).not.toBe(0);
      const perRuleParsed = JSON.parse(
        perRuleRes.stdout.slice(perRuleRes.stdout.indexOf('{')),
      ) as { diagnostics: Array<{ message: string }> };
      expect(
        perRuleParsed.diagnostics.some((d) =>
          d.message.includes('[gasalarm/no-unsupported-globals]'),
        ),
      ).toBe(true);
      expect(
        perRuleParsed.diagnostics.some((d) =>
          d.message.includes('[gasalarm/no-api-in-loop]'),
        ),
      ).toBe(false);
    }

    // 2. presets/strict + @ciderjs/gasalarm/no-container-bound-api produces exact 3 errors with no duplicates
    const comboDir = join(biomeWorkspace, 'server');
    mkdirSync(comboDir, { recursive: true });
    const comboFile = join(comboDir, 'app.ts');
    writeFileSync(
      comboFile,
      `const cached = PropertiesService.getScriptProperties().getProperty('k');
export function run(r: { getValue(): unknown }, xs: number[]) {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  for (const x of xs) {
    r.getValue();
    void x;
  }
  return [cached, ss];
}
`,
      'utf8',
    );
    const comboCfg = join(biomeWorkspace, 'biome.combo.json');
    writeFileSync(
      comboCfg,
      JSON.stringify({
        linter: { enabled: true, rules: { preset: 'none' } },
        plugins: [
          { path: '@ciderjs/gasalarm/presets/strict', includes: ['server/**'] },
          {
            path: '@ciderjs/gasalarm/no-container-bound-api',
            includes: ['server/**'],
          },
        ],
      }),
      'utf8',
    );
    const comboRes = runCommand(
      BIOME_BIN,
      ['lint', '--config-path', comboCfg, '--reporter=rdjson', comboFile],
      biomeWorkspace,
    );
    expect(comboRes.status).not.toBe(0);
    const parsed = JSON.parse(
      comboRes.stdout.slice(comboRes.stdout.indexOf('{')),
    ) as {
      diagnostics: Array<{
        severity?: string;
        message: string;
        location?: { range?: { start?: { line?: number } } };
      }>;
    };
    expect(
      parsed.diagnostics.map((d) => ({
        line: d.location?.range?.start?.line,
        severity: d.severity,
      })),
    ).toEqual([
      { line: 1, severity: 'ERROR' },
      { line: 3, severity: 'ERROR' },
      { line: 5, severity: 'ERROR' },
    ]);
    expect(parsed.diagnostics[0]?.message).toMatch(
      /^\[gasalarm\/no-top-level-side-effects\] /,
    );
    expect(parsed.diagnostics[1]?.message).toMatch(
      /^\[gasalarm\/no-container-bound-api\] /,
    );
    expect(parsed.diagnostics[2]?.message).toMatch(
      /^\[gasalarm\/no-api-in-loop\] /,
    );
  });

  it('detects scope-sensitive location/history globals in Tier-1 (Oxlint, ESLint, Biome JS) with shadowing exclusion and omits them from Biome GritQL', () => {
    const locHistFile = join(tempDir, 'location-history.ts');
    writeFileSync(
      locHistFile,
      `export function badLocHist() {
  const href = location.href;
  const gLoc = globalThis.location;
  history.pushState({}, '', '/');
  const refLoc = location;
  const refHist = history;
  return [href, gLoc, refLoc, refHist];
}
export function shadowedLocHist(history: string[]) {
  const location = { href: 'https://example.com' };
  history.push(location.href);
  const safeTypeof = typeof globalThis.location;
  const propObj = { location: 1, history: 2 };
  return [location, history, safeTypeof, propObj];
}
`,
      'utf8',
    );
    const expectedTier1 = [2, 3, 4, 5, 6];
    expect(getOxlintLines(oxlintConfigPath, locHistFile)).toEqual(
      expectedTier1,
    );
    expect(getEslintLines(eslintConfigPath, locHistFile)).toEqual(
      expectedTier1,
    );
    expect(getBiomeLines(biomeJsConfigPath, locHistFile)).toEqual(
      expectedTier1,
    );
    expect(getBiomeLines(biomeGritConfigPath, locHistFile)).toEqual([]);
  });

  it('detects all 31 newly added Range batch-equivalent APIs in no-api-in-loop across all 4 engines', () => {
    const expandedLoopFile = join(tempDir, 'expanded-loop-apis.ts');
    writeFileSync(
      expandedLoopFile,
      `export function expandedLoop(r: any) {
  for (let i = 0; i < 3; i++) {
    r.getDisplayValue();
    r.getFormulaR1C1();
    r.setFormulaR1C1('=R[0]C[-1]');
    r.getNote();
    r.setNote('note');
    r.getDataValidation();
    r.setDataValidation(null);
    r.getFontWeight();
    r.setFontWeight('bold');
    r.getFontStyle();
    r.setFontStyle('italic');
    r.getFontSize();
    r.setFontSize(12);
    r.getFontFamily();
    r.setFontFamily('Arial');
    r.getFontLine();
    r.setFontLine('underline');
    r.getRichTextValue();
    r.setRichTextValue(null);
    r.getTextStyle();
    r.setTextStyle(null);
    r.getHorizontalAlignment();
    r.setHorizontalAlignment('center');
    r.getVerticalAlignment();
    r.setVerticalAlignment('middle');
    r.getWrapStrategy();
    r.setWrapStrategy(null);
    r.getBackgroundObject();
    r.setBackgroundObject(null);
    r.getFontColorObject();
    r.setFontColorObject(null);
  }
}
`,
      'utf8',
    );
    const expectedExpanded = Array.from({ length: 31 }, (_, i) => i + 3);
    expect(getOxlintLines(oxlintConfigPath, expandedLoopFile)).toEqual(
      expectedExpanded,
    );
    expect(getEslintLines(eslintConfigPath, expandedLoopFile)).toEqual(
      expectedExpanded,
    );
    expect(getBiomeLines(biomeJsConfigPath, expandedLoopFile)).toEqual(
      expectedExpanded,
    );
    expect(getBiomeLines(biomeGritConfigPath, expandedLoopFile)).toEqual(
      expectedExpanded,
    );
  });

  it('recognizes cross-sheet getSheets() scans and tracks same-file helper indirect calls in no-api-in-loop across Tier-1 (Oxlint, ESLint, Biome JS)', () => {
    const loopTier1File = join(tempDir, 'loop-cross-sheet-and-helpers.ts');
    writeFileSync(
      loopTier1File,
      `function readA1Marker(sheet: any) {
  return String(sheet.getRange(1, 1).getValue() ?? '');
}
function enforcePlainText(cell: any) {
  cell.setNumberFormat('@');
}
function writeSingle(r: any, v: string) {
  r.setFormula(v);
}
function writeWrapper(r: any, v: string) {
  writeSingle(r, v);
}
function cycleA(n: number): number {
  return n > 0 ? cycleB(n - 1) : 0;
}
function cycleB(n: number): number {
  return n > 0 ? cycleA(n - 1) : 0;
}
function helperWithOwnLoop(r: any) {
  for (let k = 0; k < 2; k++) {
    r.getValue();
  }
}
export function runScans(ss: any, range: any, rows: string[]) {
  for (const sheet of ss.getSheets()) {
    sheet.getRange(1, 1).getValue();
    const cell = sheet.getRange(1, 1);
    cell.setValue('');
    enforcePlainText(cell);
  }
  const matched = ss.getSheets().filter((s: any) => readA1Marker(s) === 'role');
  for (const s of ss.getSheets()) {
    for (let r = 1; r <= 5; r++) {
      s.getRange(r, 1).getValue();
    }
  }
  for (const row of rows) {
    writeWrapper(range, row);
    cycleA(2);
    helperWithOwnLoop(range);
  }
  return matched;
}
export function shadowedHelper(readA1Marker: (x: unknown) => string, ss: any) {
  for (const s of ss.getSheets()) {
    readA1Marker(s);
  }
}
`,
      'utf8',
    );

    // Expected reported lines:
    // L21: r.getValue() inside helperWithOwnLoop's own loop (NOT doubled at L40!)
    // L26: direct cross-sheet getValue()
    // L28: direct cross-sheet setValue('')
    // L29: indirect cross-sheet enforcePlainText(cell) -> setNumberFormat()
    // L31: indirect cross-sheet readA1Marker(s) -> getValue()
    // L34: nested row loop inside getSheets() -> standard same-sheet range.getValues()
    // L38: indirect 2-hop writeWrapper(range, row) -> setFormula()
    const expectedLines = [21, 26, 28, 29, 31, 34, 38];
    expect(getOxlintLines(oxlintConfigPath, loopTier1File)).toEqual(
      expectedLines,
    );
    expect(getEslintLines(eslintConfigPath, loopTier1File)).toEqual(
      expectedLines,
    );
    expect(getBiomeLines(biomeJsConfigPath, loopTier1File)).toEqual(
      expectedLines,
    );

    // Verify cross-sheet vs same-sheet message differentiation on Biome JS & Oxlint
    const biomeRes = runCommand(
      BIOME_BIN,
      [
        'lint',
        '--config-path',
        biomeJsConfigPath,
        '--reporter=rdjson',
        loopTier1File,
      ],
      ROOT,
    );
    const biomeParsed = JSON.parse(
      biomeRes.stdout.slice(biomeRes.stdout.indexOf('{')),
    ) as {
      diagnostics: Array<{
        message: string;
        location?: { range?: { start?: { line?: number } } };
      }>;
    };
    const msgByLine = new Map<number, string>();
    for (const d of biomeParsed.diagnostics) {
      msgByLine.set(d.location?.range?.start?.line ?? 0, d.message);
    }
    expect(msgByLine.get(26)).toContain(
      "iterates across sheets from 'getSheets()'",
    );
    expect(msgByLine.get(28)).toContain('clearContent()');
    expect(msgByLine.get(29)).toContain("Avoid calling 'enforcePlainText()'");
    expect(msgByLine.get(29)).toContain(
      "iterates across sheets from 'getSheets()'",
    );
    expect(msgByLine.get(31)).toContain("Avoid calling 'readA1Marker()'");
    expect(msgByLine.get(31)).toContain(
      "iterates across sheets from 'getSheets()'",
    );
    expect(msgByLine.get(34)).toContain('range.getValues()');
    expect(msgByLine.get(34)).not.toContain(
      "iterates across sheets from 'getSheets()'",
    );
    expect(msgByLine.get(38)).toContain("Avoid calling 'writeWrapper()'");
    expect(msgByLine.get(38)).toContain("because it calls 'setFormula()'");
  });

  it('enforces require-lock-release (NG-1..NG-6 and OK-1..OK-6 across all 4 engines; NG-7 and shadowing across Tier-1)', () => {
    const lockFourFile = join(tempDir, 'require-lock-release-four.ts');
    writeFileSync(
      lockFourFile,
      `declare function doWork(): void;
declare function cleanup(): void;
declare function createCustomMutex(): { tryLock(ms: number): boolean };

export function ng1DirectChains() {
  LockService.getScriptLock().waitLock(10000);
  LockService.getUserLock().tryLock(5000);
  LockService.getDocumentLock().waitLock(3000);
}
export function ng2NoTryFinally() {
  const lock = LockService.getScriptLock();
  lock.waitLock(10000);
  doWork();
  lock.releaseLock();
}
export function ng3TryCatchWithoutFinally() {
  const lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    doWork();
  } catch {
    lock.releaseLock();
  }
}
export function ng4FinallyWithoutRelease() {
  const lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    doWork();
  } finally {
    cleanup();
  }
}
export function ng5IfTryLockWithoutFinally() {
  const lock = LockService.getScriptLock();
  if (lock.tryLock(10000)) {
    doWork();
    lock.releaseLock();
  }
}
export function ng6GuardReturnWithoutFinally() {
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(10000)) return;
  doWork();
  lock.releaseLock();
}
export function ok1ImmediateTryFinally() {
  const lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    doWork();
  } finally {
    lock.releaseLock();
  }
}
export function ok2GuardClauseThenTryFinally() {
  const lock = LockService.getUserLock();
  if (!lock.tryLock(10000)) return;
  try {
    doWork();
  } finally {
    lock.releaseLock();
  }
}
export function ok2BoolVarGuard() {
  const lock = LockService.getScriptLock();
  const acquired = lock.tryLock(10000);
  if (!acquired) throw new Error('busy');
  try {
    doWork();
  } finally {
    lock.releaseLock();
  }
}
export function ok3PositiveIfTryFinally() {
  const lock = LockService.getScriptLock();
  if (lock.tryLock(10000)) {
    try {
      doWork();
    } finally {
      lock.releaseLock();
    }
  }
}
export function ok4AcquireInsideTry() {
  let lock: GoogleAppsScript.Lock.Lock | null = null;
  try {
    lock = LockService.getScriptLock();
    lock.waitLock(10000);
    doWork();
  } finally {
    if (lock?.hasLock()) {
      lock.releaseLock();
    }
  }
}
export function ok4OptionalRelease() {
  const lock = LockService.getScriptLock();
  try {
    lock.waitLock(10000);
    doWork();
  } finally {
    lock?.releaseLock();
  }
}
export function ok5FactoryReturnsLock() {
  const lock = LockService.getScriptLock();
  lock.waitLock(10000);
  return lock;
}
export function ok6HasLockAndCustomMutex() {
  const lock = LockService.getScriptLock();
  if (lock.hasLock()) {
    doWork();
  }
  const mutex = createCustomMutex();
  mutex.tryLock(1000);
}
`,
      'utf8',
    );
    const expectedFour = [6, 7, 8, 12, 18, 27, 36, 43];
    expect(getOxlintLines(oxlintConfigPath, lockFourFile)).toEqual(
      expectedFour,
    );
    expect(getEslintLines(eslintConfigPath, lockFourFile)).toEqual(
      expectedFour,
    );
    expect(getBiomeLines(biomeJsConfigPath, lockFourFile)).toEqual(
      expectedFour,
    );
    expect(getBiomeLines(biomeGritConfigPath, lockFourFile)).toEqual(
      expectedFour,
    );

    // Tier-1 only: NG-7 (unprotected statement between acquire & try...finally) + LockService shadowing
    const lockTier1File = join(tempDir, 'require-lock-release-tier1.ts');
    writeFileSync(
      lockTier1File,
      `declare function riskySetup(): void;
declare function doWork(): void;

export function ng7GapBeforeTry() {
  const lock = LockService.getScriptLock();
  lock.waitLock(10000);
  riskySetup();
  try {
    doWork();
  } finally {
    lock.releaseLock();
  }
}
export function ng7GapAfterGuard() {
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(10000)) return;
  riskySetup();
  try {
    doWork();
  } finally {
    lock.releaseLock();
  }
}
export function okShadowedLockService(LockService: {
  getScriptLock(): { waitLock(ms: number): void };
}) {
  const lock = LockService.getScriptLock();
  lock.waitLock(10000);
}
`,
      'utf8',
    );
    const expectedTier1 = [6, 16];
    expect(getOxlintLines(oxlintConfigPath, lockTier1File)).toEqual(
      expectedTier1,
    );
    expect(getEslintLines(eslintConfigPath, lockTier1File)).toEqual(
      expectedTier1,
    );
    expect(getBiomeLines(biomeJsConfigPath, lockTier1File)).toEqual(
      expectedTier1,
    );
  });

  it('handles PR #20 review regressions across no-api-in-loop and require-lock-release', () => {
    // 1. no-api-in-loop Tier-1 regressions (#4, #5, #12, #13, #15, #20)
    const loopRegFile = join(tempDir, 'pr20-no-api-in-loop.ts');
    writeFileSync(
      loopRegFile,
      `const readTyped = ((r: any) => r.getValue()) satisfies (r: any) => unknown;
function helperComputedMethod(r: any) {
  return { [r.getValue()]() {} };
}
function helperInstanceField(r: any) {
  return class {
    value = r.getValue();
  };
}
function helperComputedFieldKey(r: any) {
  return class {
    [r.getValue()] = 1;
  };
}
export function loopChecks(ss: any, range: any, rows: number[]) {
  for (const sheet of ss.getSheets()) {
    sheet.getRange(1, 1).getValue();
    sheet.getRange(1, 1).getDisplayValue();
    sheet.getRange(1, 1).getNote();
    sheet.getRange(1, 1).getBackground();
  }
  const sheets = ss.getSheets();
  for (const r of rows) {
    sheets[0].getRange(r, 1).getValue();
    sheets.at(0).getRange(r, 1).getValue();
    sheets[r].getRange(1, 1).getValue();
    sheets.at(r).getRange(1, 1).getValue();
    (readTyped as typeof readTyped)(range);
    helperComputedMethod(range);
    helperInstanceField(range);
    helperComputedFieldKey(range);
  }
}
`,
      'utf8',
    );
    // Expected lines:
    // L17, L18, L19, L20 (cross-sheet direct)
    // L24, L25 (constant index -> same-sheet)
    // L26, L27 (dynamic index -> cross-sheet)
    // L28 (TS-wrapped helper decl + TS-wrapped call)
    // L29 (helper with computed method name)
    // L30 NOT reported (non-static class field initializer)
    // L31 (helper with computed class field key)
    const expectedLoopReg = [17, 18, 19, 20, 24, 25, 26, 27, 28, 29, 31];
    expect(getOxlintLines(oxlintConfigPath, loopRegFile)).toEqual(
      expectedLoopReg,
    );
    expect(getEslintLines(eslintConfigPath, loopRegFile)).toEqual(
      expectedLoopReg,
    );
    expect(getBiomeLines(biomeJsConfigPath, loopRegFile)).toEqual(
      expectedLoopReg,
    );

    // Check cross-sheet vs same-sheet and values.batchGet message accuracy (#12, #20)
    const loopBiomeRes = runCommand(
      BIOME_BIN,
      [
        'lint',
        '--config-path',
        biomeJsConfigPath,
        '--reporter=rdjson',
        loopRegFile,
      ],
      ROOT,
    );
    const loopParsed = JSON.parse(
      loopBiomeRes.stdout.slice(loopBiomeRes.stdout.indexOf('{')),
    ) as {
      diagnostics: Array<{
        message: string;
        location?: { range?: { start?: { line?: number } } };
      }>;
    };
    const loopMsgByLine = new Map<number, string>();
    for (const d of loopParsed.diagnostics) {
      loopMsgByLine.set(d.location?.range?.start?.line ?? 0, d.message);
    }
    expect(loopMsgByLine.get(17)).toContain('values.batchGet');
    expect(loopMsgByLine.get(18)).toContain('values.batchGet');
    expect(loopMsgByLine.get(19)).toContain(
      "iterates across sheets from 'getSheets()'",
    );
    expect(loopMsgByLine.get(19)).not.toContain('values.batchGet');
    expect(loopMsgByLine.get(20)).toContain(
      "iterates across sheets from 'getSheets()'",
    );
    expect(loopMsgByLine.get(20)).not.toContain('values.batchGet');
    expect(loopMsgByLine.get(24)).toContain('range.getValues()');
    expect(loopMsgByLine.get(24)).not.toContain("from 'getSheets()'");
    expect(loopMsgByLine.get(25)).toContain('range.getValues()');
    expect(loopMsgByLine.get(25)).not.toContain("from 'getSheets()'");
    expect(loopMsgByLine.get(26)).toContain("from 'getSheets()'");
    expect(loopMsgByLine.get(27)).toContain("from 'getSheets()'");

    // 2. require-lock-release 4-engine scope-boundary regressions (#1, #2, #3)
    const lockGritRegFile = join(tempDir, 'pr20-lock-four-engine.ts');
    writeFileSync(
      lockGritRegFile,
      `declare function doWork(): void;
declare function createCustomMutex(): { tryLock(ms: number): boolean };

export function ngNestedFinallyClosure() {
  const lock = LockService.getScriptLock();
  lock.waitLock(1000);
  try {
    doWork();
  } finally {
    const deferred = () => lock.releaseLock();
    void deferred;
  }
}
export function okNestedLockBindingDoesNotTaintOuter() {
  const lock = createCustomMutex();
  const inner = () => {
    const lock = LockService.getScriptLock();
    lock.waitLock(1000);
    try {
      doWork();
    } finally {
      lock.releaseLock();
    }
  };
  void inner;
  lock.tryLock(1000);
}
export function ngNestedReturnDoesNotExemptOuter() {
  const lock = LockService.getScriptLock();
  lock.waitLock(1000);
  const getter = () => {
    return lock;
  };
  void getter;
}
`,
      'utf8',
    );
    const expectedLockFourReg = [6, 30];
    expect(getOxlintLines(oxlintConfigPath, lockGritRegFile)).toEqual(
      expectedLockFourReg,
    );
    expect(getEslintLines(eslintConfigPath, lockGritRegFile)).toEqual(
      expectedLockFourReg,
    );
    expect(getBiomeLines(biomeJsConfigPath, lockGritRegFile)).toEqual(
      expectedLockFourReg,
    );
    expect(getBiomeLines(biomeGritConfigPath, lockGritRegFile)).toEqual(
      expectedLockFourReg,
    );

    // 3. require-lock-release Tier-1 semantic regressions (#7, #9, #10, #11, #17, #18, #19)
    const lockTier1RegFile = join(tempDir, 'pr20-lock-tier1.ts');
    writeFileSync(
      lockTier1RegFile,
      `declare function doWork(): void;
declare function riskySetup(): number;

export function okConstAliasRelease() {
  const lock = LockService.getScriptLock();
  const alias = lock;
  alias.waitLock(1000);
  try {
    doWork();
  } finally {
    lock.releaseLock();
  }
}
export function okAcquireOriginalReleaseAlias() {
  const lock = LockService.getScriptLock();
  const alias = lock;
  lock.waitLock(1000);
  try {
    doWork();
  } finally {
    alias.releaseLock();
  }
}
export function okParenthesizedNegatedTryLock() {
  const lock = LockService.getScriptLock();
  if (!(lock.tryLock(1000))) return;
  try {
    doWork();
  } finally {
    lock.releaseLock();
  }
}
export function okComputedMethodKeyInsideTry() {
  const lock = LockService.getScriptLock();
  try {
    const obj = { [String(lock.waitLock(1000))]() {} };
    void obj;
  } finally {
    lock.releaseLock();
  }
}
export function okAcquireInCatchWithFinally() {
  const lock = LockService.getScriptLock();
  try {
    doWork();
  } catch {
    lock.waitLock(1000);
  } finally {
    lock.releaseLock();
  }
}
export function okShortCircuitTryLockRhs(ready: boolean) {
  const lock = LockService.getScriptLock();
  if (ready && lock.tryLock(1000)) {
    try {
      doWork();
    } finally {
      lock.releaseLock();
    }
  }
}
export function okShortCircuitNegatedOrRhs(ready: boolean) {
  const lock = LockService.getScriptLock();
  if (!ready || !lock.tryLock(1000)) return;
  try {
    doWork();
  } finally {
    lock.releaseLock();
  }
}
export function ngShortCircuitTryLockLhs(ready: boolean) {
  const lock = LockService.getScriptLock();
  if (lock.tryLock(1000) && ready) {
    try {
      doWork();
    } finally {
      lock.releaseLock();
    }
  }
}
export function ngPreEvaluatedBoolVarShortCircuit(ready: boolean) {
  const lock = LockService.getScriptLock();
  const ok = lock.tryLock(1000);
  if (ready && ok) {
    try {
      doWork();
    } finally {
      lock.releaseLock();
    }
  }
}
export function ngWaitLockInPositiveIf() {
  const lock = LockService.getScriptLock();
  if (lock.waitLock(1000) as unknown as boolean) {
    try {
      doWork();
    } finally {
      lock.releaseLock();
    }
  }
}
export function ngWaitLockInNegatedIf() {
  const lock = LockService.getScriptLock();
  if (!(lock.waitLock(1000) as unknown as boolean)) return;
  try {
    doWork();
  } finally {
    lock.releaseLock();
  }
}
export function ngWaitLockInBoolVarIf() {
  const lock = LockService.getScriptLock();
  const res = lock.waitLock(1000) as unknown as boolean;
  if (!res) return;
  try {
    doWork();
  } finally {
    lock.releaseLock();
  }
}
export function ngMultiDeclaratorRiskySetup() {
  const lock = LockService.getScriptLock();
  const ok = lock.tryLock(1000), setup = riskySetup();
  if (!ok) return;
  try {
    doWork();
    void setup;
  } finally {
    lock.releaseLock();
  }
}
`,
      'utf8',
    );
    // Expected reported lines:
    // L73: ngShortCircuitTryLockLhs
    // L83: ngPreEvaluatedBoolVarShortCircuit
    // L94: ngWaitLockInPositiveIf
    // L104: ngWaitLockInNegatedIf
    // L113: ngWaitLockInBoolVarIf
    // L123: ngMultiDeclaratorRiskySetup
    const expectedLockTier1Reg = [73, 83, 94, 104, 113, 123];
    expect(getOxlintLines(oxlintConfigPath, lockTier1RegFile)).toEqual(
      expectedLockTier1Reg,
    );
    expect(getEslintLines(eslintConfigPath, lockTier1RegFile)).toEqual(
      expectedLockTier1Reg,
    );
    expect(getBiomeLines(biomeJsConfigPath, lockTier1RegFile)).toEqual(
      expectedLockTier1Reg,
    );
  });

  it('locks v1 preset rule-set contract (intentional ESTree vs Biome user-identity difference) and required publish artifacts', async () => {
    const distMod = (await import(
      pathToFileURL(resolve(ROOT, 'dist', 'index.mjs')).href
    )) as {
      recommendedRules: Record<string, string>;
      strictRules: Record<string, string>;
      standaloneRules: Record<string, string>;
      standaloneStrictRules: Record<string, string>;
      clientRules: Record<string, string>;
      plugin: {
        configs: Record<string, { rules: Record<string, string> }>;
      };
    };

    const manifest = JSON.parse(
      readFileSync(resolve(ROOT, 'biome-manifest.json'), 'utf8'),
    ) as {
      version: number;
      plugins: {
        rules: Array<Record<string, string>>;
        presets: Record<string, string[]>;
      };
      configs: Array<Record<string, string>>;
    };

    const normalizeEstree = (rulesObj: Record<string, string>): string[] =>
      Object.keys(rulesObj)
        .map((id) => id.replace(`${PLUGIN_NAME}/`, ''))
        .sort();
    const normalizeBiome = (presetRules: readonly string[]): string[] =>
      presetRules.map((id) => id.replace(/-strict$/, '')).sort();

    // 1. All 5 presets exist in ESTree configs and Biome manifest (JS & GritQL)
    const presetMap = [
      ['recommended', 'recommended', distMod.recommendedRules],
      ['strict', 'strict', distMod.strictRules],
      ['standalone', 'standalone', distMod.standaloneRules],
      ['standalone-strict', 'standaloneStrict', distMod.standaloneStrictRules],
      ['client', 'client', distMod.clientRules],
    ] as const;

    expect(presetMap.map(([name]) => name)).toEqual([...PRESET_NAMES]);

    for (const [biomeKey, estreeKey, exportedRules] of presetMap) {
      expect(distMod.plugin.configs[estreeKey]?.rules).toEqual(exportedRules);
      const jsRules = manifest.plugins.presets[biomeKey];
      const gritRules = manifest.plugins.presets[`${biomeKey}-grit`];
      expect(jsRules).toBeDefined();
      expect(gritRules).toEqual(jsRules.map((r) => `${r}-grit`));

      const estreeSet = normalizeEstree(exportedRules);
      const biomeSet = normalizeBiome(jsRules);

      if (biomeKey === 'recommended' || biomeKey === 'standalone') {
        // Intentional v1 contract: Biome adds BIOME_INFO_RULE_NAMES (info severity);
        // ESTree omits them because ESTree has no non-blocking info level.
        const diff = biomeSet.filter((r) => !estreeSet.includes(r));
        expect(diff).toEqual([...BIOME_INFO_RULE_NAMES]);
        expect(estreeSet.filter((r) => !biomeSet.includes(r))).toEqual([]);
      } else {
        // strict, standalone-strict, client have exact rule-set equality across all engines.
        expect(biomeSet).toEqual(estreeSet);
      }
    }

    // 2. Verify Biome --error-on-warnings exits 0 on user-identity info in both recommended and standalone
    const contractWs = join(tempDir, 'v1-contract-ws');
    mkdirSync(join(contractWs, 'node_modules', '@ciderjs'), {
      recursive: true,
    });
    symlinkSync(
      ROOT,
      join(contractWs, 'node_modules', '@ciderjs', 'gasalarm'),
      'junction',
    );
    const infoOnlyFile = join(contractWs, 'info-only.ts');
    writeFileSync(
      infoOnlyFile,
      `export function onOpen() {
  return Session.getActiveUser().getEmail();
}
`,
      'utf8',
    );

    for (const presetPath of [
      '@ciderjs/gasalarm/presets/recommended',
      '@ciderjs/gasalarm/presets/recommended-grit',
      '@ciderjs/gasalarm/presets/standalone',
      '@ciderjs/gasalarm/presets/standalone-grit',
    ]) {
      const cfgPath = join(
        contractWs,
        `biome.${presetPath.replaceAll('/', '_')}.json`,
      );
      writeFileSync(
        cfgPath,
        JSON.stringify({
          linter: { enabled: true, rules: { preset: 'none' } },
          plugins: [presetPath],
        }),
        'utf8',
      );
      const res = runCommand(
        BIOME_BIN,
        [
          'lint',
          '--config-path',
          cfgPath,
          '--error-on-warnings',
          '--reporter=rdjson',
          infoOnlyFile,
        ],
        contractWs,
      );
      expect(res.status, `Expected exit 0 for ${presetPath}`).toBe(0);
      const parsed = JSON.parse(res.stdout.slice(res.stdout.indexOf('{'))) as {
        diagnostics: Array<{ severity?: string; message?: string }>;
      };
      expect(parsed.diagnostics).toHaveLength(1);
      expect(parsed.diagnostics[0]?.severity).toBe('INFO');
      expect(parsed.diagnostics[0]?.message).toContain(
        '[gasalarm/no-simple-trigger-user-identity]',
      );
    }

    // 3. Required publish artifacts & manifest references all exist on disk
    const requiredFiles = [
      'LICENSE',
      'README.md',
      'biome-manifest.json',
      'package.json',
      'dist/index.mjs',
      'dist/index.cjs',
      'dist/index.d.mts',
      'dist/index.d.cts',
      'dist/index.d.ts',
      'dist/spec.mjs',
      'dist/spec.cjs',
      'dist/spec.d.mts',
      'dist/spec.d.cts',
      'dist/biome/preset.json',
      'dist/biome/preset-strict.json',
      'dist/biome/preset-standalone.json',
      'dist/biome/preset-standalone-strict.json',
      'dist/biome/preset-client.json',
    ];
    for (const entry of [...manifest.plugins.rules, ...manifest.configs]) {
      for (const relPath of Object.values(entry)) {
        requiredFiles.push(relPath.replace(/^\.\//, ''));
      }
    }
    for (const rel of new Set(requiredFiles)) {
      expect(existsSync(resolve(ROOT, rel)), `Missing artifact: ${rel}`).toBe(
        true,
      );
    }
  });
});
