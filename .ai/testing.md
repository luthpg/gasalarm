# Testing & Packaging Verification

## 1. 検証コマンド一覧

| 目的 | コマンド | 検証対象 |
| :--- | :--- | :--- |
| Lint / Format | `pnpm run lint` | `src/`, `scripts/`, `tests/`（`tests/fixtures/` 除外）, ルート `*.ts` / `*.json` |
| 型チェック | `pnpm run typecheck` | `tsc --noEmit`（`src`, `scripts`, `tests`, `*.ts`） |
| ビルド & 梱包 lint | `pnpm run build` | `tsdown` → `generate:biome` → `publint` |
| パリティテスト | `pnpm run test` | `tests/parity.test.ts`（`dist/` に対する Oxlint / ESLint / Biome JS / Biome GritQL の検出件数・行番号パリティ検証） |
| Tarball 確認 | `pnpm run pack:check` | `npm pack --dry-run --ignore-scripts`（`dist/`, `biome-manifest.json`, `README.md`, `LICENSE`, `package.json` のみか） |
| ナレッジ検証 | `pnpm run check:knowledge` | ドキュメント参照切れ 0 件 |
| Doc-Sync 検証 | `pnpm run check:doc-sync` | 変更に対する同期漏れ確認 |

## 2. テスト設計ルール

- **事前ビルド必須**: `tests/parity.test.ts` は `dist/index.mjs`、`dist/biome/js/*.js`、`dist/biome/js/strict/*.js`、`dist/biome/rules/*.grit`、`dist/biome/rules/strict/*.grit`、`dist/biome/preset*.json`、`biome-manifest.json` を読み込む。ルールや生成スクリプトを変更したら、必ず `pnpm run build` 後に `pnpm run test` を実行する（`pnpm run ci` なら順序保証済み）。
- **フィクスチャ規約**:
  - `tests/fixtures/valid.ts`: 誤検知（false positive）してはならない GAS 正常コード（シンプルトリガー許可 API・`Protection.addEditor`・`onInstall`/`onFormSubmit`・実機利用可能な `WebAssembly` / ES2024 メソッド・`google.script.run` 向け一般公開 `async` 関数等を含む）。`biome.json` と `tsconfig.json` の検査対象から意図的に除外されている。
  - `tests/fixtures/invalid.ts`: 推奨 9 ルール（`RECOMMENDED_RULE_NAMES`）で検出されるべき違反コード。
- **4 エンジンパリティ確認**: ルール追加・変更時は Oxlint（`--format=json`）・ESLint（`--format json`）・Biome JS（`dist/biome/js/*.js`, `--reporter=rdjson`）・Biome GritQL（`dist/biome/rules/*.grit`, `--reporter=rdjson`）の 4 エンジンで `valid.ts`・`invalid.ts`・全ループ形態（`for (const/let/var ... of/in ...)`・単文ループ・`for await`・配列コールバック・ネスト非反復関数除外）・各新ルール専用フィクスチャ（`no-container-bound-api`, `no-illegal-gas-run-args`［`Date` / 関数 / `BigInt` / `Map` / `Set` / `RegExp` / TypedArray 12 種＋スプレッド変換非誤検知］, モダン Web 標準 API `structuredClone`/`AbortSignal`/`Headers`/`Request`/`Response` と型注釈・型クエリ・`import type` 非誤検知等）および 4 プリセット（`recommended`, `strict`, `standalone`, `client` と重要度昇格）に対する診断件数・行番号・重要度・Biome `[gasalarm/<rule>] ` プレフィックスが仕様通り一致することを検証する。さらに Oxlint / ESLint / Biome JS の 3 エンジンでシャドーイング・オブジェクトショートハンド `{ fetch }` 単一報告および分割代入除外・裸識別子エイリアス・インラインコメント付き `type` import・シンプルトリガーの間接呼び出し追跡（循環参照ガード含む）・`Protection` 変数束縛除外・`google.script.run` のシャドーイング／静的ブラケット記法・Biome `INFO` severity（`--error-on-warnings` 終了コード `0`）・`// biome-ignore lint/plugin:` 局所抑制・`presets/strict` + `no-container-bound-api` 併用を検証し、Oxlint / ESLint の ESTree 2 エンジンでルールオプション（`allow`, `additionalCalls`）および手動置換 Suggestion（呼び出し形・置換先シャドーイングガード含む ESLint `suggestions` 適用および Oxlint `--fix-suggestions` 出力コード一致）を検証する。
- **Playground 結合検証**: `playground/fullstack/`（pnpm workspace 経由の `@ciderjs/gasalarm` 参照）で、Oxlint `overrides`・Biome `biome-manifest.json` 既定 JS プリセット（`recommended` + `client`）および GritQL フォールバック（`recommended-grit` + `client-grit`）＋`includes`・ESLint Flat Config（`files` 指定）による `src/server/**` + `src/shared/**`（サーバー規約）および `src/client/**`（クライアント規約）のディレクトリ限定適用を `tests/parity.test.ts` から検証する。

## 3. テスト失敗時の原則

- テスト失敗時はまず仕様契約（ESTree / Biome JS / GritQL の表現差やフィクスチャの妥当性）を確認する。
- 期待値を緩めて通す改変や、原因報告なしの実装独断改変を行わない。
