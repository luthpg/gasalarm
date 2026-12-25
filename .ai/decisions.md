# Design Decisions（ADR 要約）

## ADR-001: `src/spec.ts` を単一情報源（SSoT）にする

- **決定**: 対象グローバル、Node 組み込み、GAS トリガー名、ループ内 API、ルール名一覧を `src/spec.ts` に集約し、ESTree ルールと Biome GritQL 生成スクリプトの両方から参照する。
- **理由**: Oxlint / ESLint / Biome の 3 リンター間でルール定義がドリフトするのを防ぎ、利用者も `./spec` 経由で同一仕様を参照できるようにするため。

## ADR-002: ランタイム依存ゼロ・自前最小 AST 型

- **決定**: `dependencies` / `peerDependencies` を持たず、`src/estree/types.ts` に最小限の `AstNode` / `RuleContext` / `RuleModule` を定義する。
- **理由**: Oxlint JS プラグインと ESLint Flat Config の双方に軽量に組み込めるようにし、依存解決トラブルや tarball 肥大を避けるため。

## ADR-003: Dual Format 出力（ESM + CJS + 型定義複製）

- **決定**: `tsdown` で `esm` / `cjs` と `dts`（`fixedExtension: true`）を出力し、`onSuccess` で `dist/index.d.mts` を `dist/index.d.ts` に複製する。
- **理由**: ESM / CJS 両消費者と、`types` 解決挙動の異なる TypeScript / エディタ設定の両方に対応するため。

## ADR-004: ビルド済み `dist/` に対するパリティテスト

- **決定**: `tests/parity.test.ts` は `src/` を直接テストせず、ビルド済み `dist/index.mjs` と `dist/biome/rules/*.grit` を実際の `oxlint` / `biome` CLI バイナリへ渡して検証する。
- **理由**: バンドル・GritQL 生成・`exports` 配線を含めた公開物そのものの動作を保証するため。

## ADR-005: `scripts/knowledge/` はゼロ依存 `.ts`（`tsx` 実行）

- **決定**: 検証スクリプトに外部ライブラリ（`simple-git` 等）を追加せず、Node.js 標準モジュールのみの `.ts` ファイルとし、既存 `devDependencies` の `tsx` で実行する。
- **理由**: `package.json` 依存を増やさず、`tsconfig.json` と `biome.json` の既存検査対象に自然に乗せるため。
