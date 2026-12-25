# Pitfalls: Testing & Runtime

### ESTree 側と Biome GritQL 側の検出範囲差

- **NG**: 片側（ESTree または GritQL）だけを更新して完了とみなす。
- **OK**: 以下の既知の表現差は GritQL の表現力上限として当面許容する（将来 Biome の JS プラグインが正式安定化した段階で解消を検討）。変更時は両系統と `tests/parity.test.ts` を確認する。
  - `no-unsupported-globals`: ESTree は `Identifier`・`globalThis.X`・`global.X`＋スコープシャドウ判定。GritQL は呼び出し / `new` / `process.$prop` / `Buffer.$prop` / `globalThis.X` パターン。
  - `no-node-builtins`: ESTree は `export ... from` と `import()` も検査。GritQL は `import` と `require()` のみ。
  - `no-async-trigger`: ESTree は `FunctionExpression` や非 `const` 宣言も検査。GritQL は `async function` と `const ... = async (...) =>`。
  - `no-api-in-loop`: ESTree は `reduceRight` / `flatMap` / `some` / `every` / `find` / `findIndex` も検査。GritQL は `forEach` / `map` / `reduce` / `filter` のみ。
- **理由**: Oxlint / ESLint と Biome で意図しないパリティ欠落が起きるのを防ぐため。
- **参照**: `src/estree/rules/`, `scripts/generate-biome-plugins.ts`, `tests/parity.test.ts`

### 未ビルド `dist/` に対するテスト実行

- **NG**: `src/` や `scripts/generate-biome-plugins.ts` を編集後、`pnpm run test` だけ実行して満足する。
- **OK**: 必ず `pnpm run build` 後に `pnpm run test`（または `pnpm run ci`）を実行する。
- **理由**: `tests/parity.test.ts` は `dist/index.mjs` と `dist/biome/` を参照するため、古いビルド結果をテストしてしまう。
- **参照**: `tests/parity.test.ts`, `.ai/testing.md`

### リンター間の `sourceCode.getScope` API 差異

- **NG**: `context.sourceCode.getScope(node)` の存在や戻り値構造を無防備に前提にする。
- **OK**: `src/estree/types.ts` の `isShadowedInScope` のようにオプショナルチェーンと `try/catch` フォールバックを維持する。
- **理由**: Oxlint と ESLint で実行時スコープ API が異なる場合でもクラッシュさせないため。
- **参照**: `src/estree/types.ts`
