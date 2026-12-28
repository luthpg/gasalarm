# Pitfalls: Packaging & Types

### `exports` の条件順序と `index.d.ts` 互換

- **NG**: `package.json` の `exports` で `"default"` を `"types"` より先に書く、または `tsdown.config.ts` の `onSuccess` 複製を削除する。
- **OK**: `"types"` を先頭に配置し、`dist/index.d.mts` → `dist/index.d.ts` の複製を維持する。変更後は必ず `pnpm run build`（`publint` 含む）を実行する。
- **理由**: TypeScript や `publint` が条件順序違反やクラシック解決時の型欠落としてエラー・不整合になるため。
- **参照**: `package.json`, `tsdown.config.ts`

### ESM / CJS dual-package と相対拡張子

- **NG**: `src/` 内で拡張子なしの相対インポート（例: `from './spec'`）や `src/` 外への参照を書く。
- **OK**: すべての相対インポートに `.js` 拡張子を付け、`src/index.ts` と `src/spec.ts` を公開エントリとして自己完結させる。
- **理由**: `type: "module"` と `moduleResolution: "bundler"` の両環境で安全に解決・出力するため。
- **参照**: `tsconfig.json`, `.ai/architecture.md`

### `files` ホワイトリスト漏れと tarball 汚染

- **NG**: `package.json` の `"files"` を削除する、または `"."` や `"scripts"` を含める。
- **OK**: `"files": ["dist", "biome-manifest.json", "README.md"]` を維持し、設定変更時は `pnpm run pack:check` で実測する。
- **理由**: `.ai/`, `.agents/`, `AGENTS.md`, `scripts/`, `tests/` が npm 公開物に混入するのを防ぐため。
- **参照**: `package.json`, `.ai/invariants.md`

### Biome JS プラグインの単一ファイル化と `@biomejs/runtime` の依存分離

- **NG**: `@biomejs/runtime` を `dependencies` に入れる、または `dist/biome/js/*.js` を共通チャンク分割・`.mjs` 出力にする。
- **OK**: `@biomejs/runtime` は型チェック用の `devDependencies` のみとし、`tsdown.config.ts` でルール単位エントリ・`fixedExtension: false`（`.js` 出力）・`platform: 'neutral'`・`deps.neverBundle: ['@biomejs/runtime/plugin']` で単一ファイル化する。
- **理由**: `@biomejs/runtime/plugin` は Biome 2.6+ 内蔵 `boa` ランタイムが解決するため外部化が必須であり、ルール単位の自己完結 `.js` にすることでランタイム依存ゼロとマニフェスト解決の安定性を両立できるため。
- **参照**: `tsdown.config.ts`, `package.json`, `biome-manifest.json`
