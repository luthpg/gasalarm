import { copyFileSync, existsSync, readdirSync } from 'node:fs';
import { basename, resolve } from 'node:path';
import { defineConfig } from 'tsdown';

function listBiomeJsEntries(dir: string, relativePrefix: string) {
  return readdirSync(dir)
    .filter((file) => file.endsWith('.ts'))
    .sort()
    .map((file) => ({
      name: basename(file, '.ts'),
      path: `${relativePrefix}/${file}`,
    }));
}

const biomeJsRuleEntries = listBiomeJsEntries(
  resolve('src', 'biome', 'rules'),
  'src/biome/rules',
);
const biomeJsStrictRuleEntries = listBiomeJsEntries(
  resolve('src', 'biome', 'strict'),
  'src/biome/strict',
);

function createBiomeJsBuildConfig(
  entry: { name: string; path: string },
  outDir: string,
) {
  return {
    entry: { [entry.name]: entry.path },
    outDir,
    format: ['esm' as const],
    platform: 'neutral' as const,
    fixedExtension: false,
    dts: false,
    clean: false,
    deps: {
      neverBundle: ['@biomejs/runtime/plugin'],
    },
  };
}

export default defineConfig([
  {
    entry: ['src/index.ts', 'src/spec.ts'],
    outDir: 'dist',
    format: ['esm', 'cjs'],
    fixedExtension: true,
    dts: true,
    clean: true,
    onSuccess() {
      const dmts = resolve('dist', 'index.d.mts');
      const dts = resolve('dist', 'index.d.ts');
      if (existsSync(dmts) && !existsSync(dts)) {
        copyFileSync(dmts, dts);
      }
    },
  },
  ...biomeJsRuleEntries.map((entry) =>
    createBiomeJsBuildConfig(entry, 'dist/biome/js'),
  ),
  ...biomeJsStrictRuleEntries.map((entry) =>
    createBiomeJsBuildConfig(entry, 'dist/biome/js/strict'),
  ),
]);
