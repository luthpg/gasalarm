import { copyFileSync, existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { defineConfig } from 'tsdown';

export default defineConfig({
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
});
