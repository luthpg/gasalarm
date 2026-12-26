import { execFileSync } from 'node:child_process';
import {
  existsSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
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

describe('gasalarm parity tests (Oxlint, ESLint & Biome)', () => {
  let tempDir: string;
  let oxlintConfigPath: string;
  let biomeConfigPath: string;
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

    // Biome config referencing generated dist/biome/rules/*.grit
    biomeConfigPath = join(tempDir, 'biome.json');
    const biomeConfig = {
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
      biomeConfigPath,
      JSON.stringify(biomeConfig, null, 2),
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

  it('generates all Biome GritQL plugin files, preset.json, and biome-manifest.json', () => {
    expect(existsSync(resolve(ROOT, 'dist', 'biome', 'preset.json'))).toBe(
      true,
    );
    expect(existsSync(resolve(ROOT, 'biome-manifest.json'))).toBe(true);
    for (const rule of RULE_NAMES) {
      expect(
        existsSync(resolve(ROOT, 'dist', 'biome', 'rules', `${rule}.grit`)),
      ).toBe(true);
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

  it('Biome GritQL plugins report zero diagnostics on valid.ts', () => {
    const res = runCommand(
      BIOME_BIN,
      ['lint', '--config-path', biomeConfigPath, VALID_FIXTURE],
      ROOT,
    );
    expect(res.status, `Biome output:\n${res.output}`).toBe(0);
  });

  it('Biome GritQL plugins detect all 6 rule categories on invalid.ts', () => {
    const res = runCommand(
      BIOME_BIN,
      [
        'lint',
        '--config-path',
        biomeConfigPath,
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

  it('Oxlint, ESLint, and Biome report identical diagnostic counts and line numbers on valid.ts and invalid.ts', () => {
    expect(getOxlintLines(oxlintConfigPath, VALID_FIXTURE)).toEqual([]);
    expect(getEslintLines(eslintConfigPath, VALID_FIXTURE)).toEqual([]);
    expect(getBiomeLines(biomeConfigPath, VALID_FIXTURE)).toEqual([]);

    const oxlintLines = getOxlintLines(oxlintConfigPath, INVALID_FIXTURE);
    const eslintLines = getEslintLines(eslintConfigPath, INVALID_FIXTURE);
    const biomeLines = getBiomeLines(biomeConfigPath, INVALID_FIXTURE);

    expect(oxlintLines.length).toBeGreaterThanOrEqual(30);
    expect(eslintLines).toEqual(oxlintLines);
    expect(biomeLines).toEqual(oxlintLines);
  });

  it('detects remaining Web API globals across Oxlint, ESLint, and Biome', () => {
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
    expect(getBiomeLines(biomeConfigPath, filePath)).toEqual(expectedLines);
  });

  it('handles typeof expressions, namespace re-exports, and type-only import edge cases across Oxlint, ESLint, and Biome', () => {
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
    expect(getBiomeLines(biomeConfigPath, edgeFile)).toEqual(expectedLines);
  });

  it('respects local and top-level shadowing in ESTree linters (Oxlint & ESLint)', () => {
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

    it('Biome manifest preset with includes allows src/client and catches all 6 rules in src/server', () => {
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
