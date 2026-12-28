import { copyFileSync, existsSync, readdirSync } from 'node:fs';
import { basename, resolve } from 'node:path';
import { defineConfig } from 'tsdown';

const biomeJsRulesDir = resolve('src', 'biome', 'rules');
const biomeJsRuleEntries = readdirSync(biomeJsRulesDir)
  .filter((file) => file.endsWith('.ts'))
  .sort()
  .map((file) => ({
    name: basename(file, '.ts'),
    path: `src/biome/rules/${file}`,
  }));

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
  ...biomeJsRuleEntries.map(({ name, path }) => ({
    entry: { [name]: path },
    outDir: 'dist/biome/js',
    format: ['esm' as const],
    platform: 'neutral' as const,
    fixedExtension: false,
    dts: false,
    clean: false,
    deps: {
      neverBundle: ['@biomejs/runtime/plugin'],
    },
  })),
]);
