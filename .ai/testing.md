# Testing & Packaging Verification

## 1. 検証コマンド一覧

| 目的 | コマンド | 検証対象 |
| :--- | :--- | :--- |
| Lint / Format | `pnpm run lint` | `src/`, `scripts/`, `tests/`（`tests/fixtures/` 除外）, ルート `*.ts` / `*.json` |
| 型チェック | `pnpm run typecheck` | `tsc --noEmit`（`src`, `scripts`, `tests`, `*.ts`） |
| ビルド & 梱包 lint | `pnpm run build` | `tsdown` → `generate:biome` → `publint` |
| パリティテスト | `pnpm run test` | `tests/parity.test.ts`（`dist/` に対する Oxlint / ESLint / Biome の検出件数・行番号パリティ検証） |
| Tarball 確認 | `pnpm run pack:check` | `npm pack --dry-run --ignore-scripts`（`dist/` と `README.md` のみか） |
| ナレッジ検証 | `pnpm run check:knowledge` | ドキュメント参照切れ 0 件 |
| Doc-Sync 検証 | `pnpm run check:doc-sync` | 変更に対する同期漏れ確認 |

## 2. テスト設計ルール

- **事前ビルド必須**: `tests/parity.test.ts` は `dist/index.mjs` と `dist/biome/rules/*.grit`、`dist/biome/preset.json` を読み込む。ルールや生成スクリプトを変更したら、必ず `pnpm run build` 後に `pnpm run test` を実行する（`pnpm run ci` なら順序保証済み）。
- **フィクスチャ規約**:
  - `tests/fixtures/valid.ts`: 誤検知（false positive）してはならない GAS 正常コード。`biome.json` と `tsconfig.json` の検査対象から意図的に除外されている。
  - `tests/fixtures/invalid.ts`: 全 6 ルールで検出されるべき違反コード。
- **3 リンターのパリティ確認**: ルール追加・変更時は Oxlint（`--format=json`）・ESLint（`--format json`）・Biome（`--reporter=rdjson`）の 3 リンターで `valid.ts`・`invalid.ts` に対する診断件数と行番号が完全一致することを検証する。ESTree 側のシャドーイング挙動（ローカル宣言およびスクリプトモードのトップレベル宣言）も個別テストで担保する。
- **Playground 結合検証**: `playground/fullstack/`（pnpm workspace 経由の `@ciderjs/gasalarm` 参照）で、Oxlint `overrides`・Biome `biome-manifest.json` + `includes`・ESLint Flat Config（`files` 指定）による 3 リンター共通のディレクトリ限定適用を `tests/parity.test.ts` から検証する。

## 3. テスト失敗時の原則

- テスト失敗時はまず仕様契約（ESTree / GritQL の表現差やフィクスチャの妥当性）を確認する。
- 期待値を緩めて通す改変や、原因報告なしの実装独断改変を行わない。
