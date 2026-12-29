# Project Rules & System Instructions

## 0. Core Guardrails（絶対不変原則）

- **`main` 直接コミット・プッシュ・PR 独断マージ禁止**: 必ず最新 `origin/main` からトピックブランチを切り、PR 作成後は人間のレビュー・手動マージ（または明示的なマージ承認）を待つ。
- **提案と合意の分離（先走り実装禁止）**: 調査・相談指示、方針変更（replan）、公開 API の破壊的変更、外部レビュー指摘対応時は、分析と方針案の提示のみで停止し、ユーザーの明示承認後に着手する。
- **Public API & SemVer 保護**: `package.json` の `exports`・公開関数シグネチャ・公開型・ルール仕様（`src/spec.ts`）・デフォルト重要度の破壊的変更は、明示合意と移行ガイドなしに行わない。
- **テスト失敗時の実装独断改変禁止**: まずテスト側・仕様契約（ESTree / GritQL パリティ含む）を確認し、実装修正が必要な場合は事象・原因・修正案を報告して合意を得る。
- **Tarball クリーン性（公開物汚染禁止）**: `.ai/`, `.agents/`, `AGENTS.md`, `scripts/`, `tests/`, `playground/` が npm 公開物に含まれないよう `package.json` の `"files"` ホワイトリスト（`["dist", "biome-manifest.json", "README.md", "LICENSE"]`）を維持する。
- **Single Source of Truth & KISS**: ルール定義の根拠を `src/spec.ts` に一本化し、冗長な互換ラッパーや二重実装を禁止する。公開境界は `package.json` の `exports` と `src/index.ts` / `src/spec.ts` に集約する。
- **機密ファイル閲覧・編集禁止**: `.env` / `.env.*` / `.npmrc`（トークン記載時）はツールで閲覧・編集しない。
- **コミット前ゲート**: `pnpm run ci`（`lint`, `typecheck`, `build`（`publint` 含む）, `test`, `check:knowledge`）・`pnpm run pack:check`・`pnpm run check:doc-sync` を必ず通過させる。

## 1. Environment & Verification Commands

- **Package Manager / Runtime**: `pnpm@12.30.1` / Node `>=22.12.0`（`type: "module"`, ランタイム依存 0）。
- **主要コマンド**:
  - `pnpm run check` — Biome フォーマット・リント自動修正
  - `pnpm run lint` — Biome CI チェック
  - `pnpm run typecheck` — `tsc --noEmit`
  - `pnpm run build` — `tsdown && pnpm run generate:biome && publint`
  - `pnpm run test` — `vitest run`（ビルド済み `dist/` に対する Oxlint / Biome パリティテスト）
  - `pnpm run ci` — `lint`, `typecheck`, `build`, `test`, `check:knowledge`
  - `pnpm run pack:check` — `npm pack --dry-run --ignore-scripts`
  - `pnpm run check:knowledge` — ナレッジ参照切れ検証（`tsx scripts/knowledge/check-knowledge-refs.ts`）
  - `pnpm run check:doc-sync` — 変更ファイルとドキュメント同期漏れ検証（`tsx scripts/knowledge/check-doc-sync.ts`）

## 2. Package Structure

- `src/index.ts` — Oxlint / ESLint 共通プラグインエントリポイント
- `src/spec.ts` — ルール定義データの SSoT（非対応グローバル、Node 組み込み、GAS トリガー、ループ内 API）
- `src/estree/types.ts` — `AstNode` / `RuleContext` / `RuleModule` とスコープ判定ヘルパー
- `src/estree/rules/` — 6 ルールの ESTree 実装
- `scripts/generate-biome-plugins.ts` — `src/spec.ts` から `dist/biome/` の GritQL プラグイン・`preset.json` を生成
- `scripts/knowledge/` — ゼロ依存のナレッジ検証スクリプト
- `tests/` — `tests/parity.test.ts` と `tests/fixtures/`
- `.ai/` — ドメイン分割されたオンデマンドナレッジ
- `.agents/skills/` — 定型作業の専門手順書

## 3. Context Selection & Skills（オンデマンド読み込み）

- **タスク着手時**: 必ず [`.ai/workflows/context-selection.md`](./.ai/workflows/context-selection.md) で該当タスク種別の最小限の `.ai/` ファイルのみを参照し、応答冒頭で「**【タスク種別】〇〇（参照: `.ai/...`）**」を宣言する。
- **知見還元（Human-in-the-Loop）**: 普遍的知見を得たら独断で書かず、[`.ai/workflows/knowledge-feedback.md`](./.ai/workflows/knowledge-feedback.md) に従い草案提示・合意後に `.ai/pitfalls/` へ追記する。
- **専門スキル**: Git / PR / コミット運用は [`.agents/skills/pr-and-git-workflow/SKILL.md`](./.agents/skills/pr-and-git-workflow/SKILL.md) を参照する。

## 4. `AGENTS.md` 編集指針（トークン効率・SSoT 維持）

1. **行数上限（100 行以内）**: 常時ロードされるため肥大化を防ぐ。
2. **記載範囲の限定**: 全タスク共通の絶対禁止事項・主要コマンド・構成サマリー・ルーティング起点のみ。
3. **二重記載禁止**: API 契約・梱包規約・障害事例は `.ai/` または `.agents/skills/` へ分離し 1 行リンクのみ置く。
4. **編集後検証**: 編集後は必ず `pnpm run check:knowledge` でリンク整合性を検証する。
