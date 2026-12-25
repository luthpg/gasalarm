import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { PLUGIN_NAME, RULE_NAMES } from '../src/spec.js';

const ROOT = resolve(import.meta.dirname, '..');
const FIXTURES_DIR = resolve(ROOT, 'tests', 'fixtures');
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

function runCommand(
  scriptPath: string,
  args: string[],
  cwd: string,
): { status: number; output: string } {
  try {
    const stdout = execFileSync(process.execPath, [scriptPath, ...args], {
      cwd,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    return { status: 0, output: stdout };
  } catch (err) {
    const e = err as { status?: number; stdout?: string; stderr?: string };
    return {
      status: e.status ?? 1,
      output: `${e.stdout ?? ''}\n${e.stderr ?? ''}`,
    };
  }
}

describe('gasalarm parity tests (Oxlint & Biome)', () => {
  let tempDir: string;
  let oxlintConfigPath: string;
  let biomeConfigPath: string;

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
      ['lint', '--config-path', biomeConfigPath, INVALID_FIXTURE],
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

  describe('playground/fullstack directory-scoped integration', () => {
    const PLAYGROUND_DIR = resolve(ROOT, 'playground', 'fullstack');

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
      const ESLINT_BIN = resolve(
        PLAYGROUND_DIR,
        'node_modules',
        'eslint',
        'bin',
        'eslint.js',
      );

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
