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
  - `tests/fixtures/invalid.ts`: 推奨 10 ルール（`RECOMMENDED_RULE_NAMES`、`require-lock-release` 含む）で検出されるべき違反コード。
- **4 エンジンパリティ確認**: ルール追加・変更時は Oxlint（`--format=json`）・ESLint（`--format json`）・Biome JS（`dist/biome/js/*.js`, `--reporter=rdjson`）・Biome GritQL（`dist/biome/rules/*.grit`, `--reporter=rdjson`）の 4 エンジンで `valid.ts`・`invalid.ts`・全ループ形態（`for (const/let/var ... of/in ...)`・単文ループ・`for await`・計算プロパティ名・直接配列コールバック・非直接/ネスト関数除外）・拡張 42 種 `LOOP_SENSITIVE_APIS`・`require-lock-release`（NG-1〜NG-6 / OK-1〜OK-6）・各新ルール専用フィクスチャ（`no-container-bound-api`, `no-illegal-gas-run-args`, モダン Web 標準 API 等）および 5 プリセット（`recommended`, `strict`, `standalone`, `standalone-strict` / `standaloneStrict`, `client` と重要度昇格、ならびに ESTree vs Biome の意図的差分契約・`--error-on-warnings` 終了コード `0`・必須公開ファイル存在確認）に対する診断件数・行番号・重要度・Biome `[gasalarm/<rule>] ` プレフィックスが仕様通り一致することを検証する。さらに Tier-1 3 エンジン（Oxlint / ESLint / Biome JS）で `location`/`history`（`scopeSensitive: true`、GritQL 非検出確認含む）・シャドーイング・オブジェクトショートハンド `{ fetch }` 単一報告および分割代入除外・`no-api-in-loop` の `getSheets()` シート跨ぎ専用案内（ネスト行ループ除外含む）＆同一ファイル内ヘルパー間接追跡（相互再帰ガード・内部ループ二重報告防止含む）・`require-lock-release` の NG-7（取得〜`try` 間未保護文）および `LockService` シャドーイング・シンプルトリガー間接追跡＆`Protection` 変数束縛除外・`google.script.run` シャドーイング＆静的ブラケット記法・Biome `INFO` severity（`--error-on-warnings` 終了コード `0`）・`// biome-ignore lint/plugin/@ciderjs/gasalarm/<rule>:` 個別ルール局所抑制および `// biome-ignore lint/plugin:` 全プラグイン局所抑制を検証し、ESTree 2 エンジンでルールオプション（`allow`, `additionalCalls`）および手動置換 Suggestion を検証する。
- **Playground 結合検証**: `playground/fullstack/`（pnpm workspace 経由の `@ciderjs/gasalarm` 参照）で、Oxlint `overrides`・Biome `biome-manifest.json` 既定 JS プリセット（`recommended` + `client`）および GritQL フォールバック（`recommended-grit` + `client-grit`）＋`includes`・ESLint Flat Config（`files` 指定）による `src/server/**` + `src/shared/**`（サーバー規約）および `src/client/**`（クライアント規約）のディレクトリ限定適用を `tests/parity.test.ts` から検証する。

## 3. テスト失敗時の原則

- テスト失敗時はまず仕様契約（ESTree / Biome JS / GritQL の表現差やフィクスチャの妥当性）を確認する。
- 期待値を緩めて通す改変や、原因報告なしの実装独断改変を行わない。
