# `.ai/` Knowledge Base Guide

`@ciderjs/gasalarm` の AI エージェント向けナレッジベース。コンテキスト効率と単一情報源（SSoT）を維持しつつ、Public API 契約・ESTree/GritQL パリティ・tarball クリーン性を守る。

## 1. 4 層の役割分担

| 層 | 配置 | 役割 | 読み込み方針 |
| :--- | :--- | :--- | :--- |
| Layer 1 | `AGENTS.md` | 常時ロードの絶対原則・コマンド・構成・ルーティング起点（100 行以内） | 常時ロード |
| Layer 2 | `.ai/` | 圧縮・ドメイン分割された設計知識・不変条件・落とし穴（各 200 行以内目安） | タスク種別に応じてオンデマンド |
| Layer 3 | `.agents/skills/` | 定型作業の実行手順書（Git/PR 運用など） | 該当作業時のみ |
| Layer 4 | `README.md` | 利用者向け正規ドキュメント | 公開契約・利用例の確認時のみ |

## 2. SSoT 優先順位（矛盾時）

1. ユーザーの明示決定
2. 公開済み SemVer 契約（`package.json` `exports`・公開型定義）
3. 現行プロダクション実装（`src/`、`scripts/generate-biome-plugins.ts`）
4. `README.md` の最新仕様
5. Git 履歴・Issue / PR
6. `.ai/` の既存記述

矛盾を見つけたら古い記述を正として実装せず、ユーザーに確認して同期する。

## 3. ディレクトリ構成

- `.ai/architecture.md` — モジュール境界・二重出力（ESTree / Biome GritQL）・依存関係方針
- `.ai/invariants.md` — 破壊厳禁の不変条件（SemVer・`exports`・`files`・パリティ・セキュリティ）
- `.ai/api-contract.md` — 公開エントリポイント・6 ルール・データ定数契約
- `.ai/patterns.md` — 内部設計パターン（`RuleModule`, スコープ判定, GritQL 生成）
- `.ai/decisions.md` — 主要設計判断（ADR 要約）
- `.ai/testing.md` — ビルド済み `dist/` パリティテスト・`publint`・`pack:check` 規約
- `.ai/pitfalls.md` — ドメイン別落とし穴一覧とキーワード逆引き索引
- `.ai/pitfalls/` — ドメイン別ファイル群（各 200 行以内）
- `.ai/workflows/` — `context-selection.md`, `doc-sync.md`, `knowledge-feedback.md`

## 4. 記録すべきもの / 禁止するもの

- **記録する**: 再発する設計制約、ESTree と GritQL の差異、梱包・型定義の罠、検証ゲートで検知すべきルール。
- **記録しない**: 一時的な作業ログ、機密情報（`.env` / トークン）、`src/` を読めば自明な逐語的コピー、`file:///` 絶対パス。

## 5. 機械検証コマンド

- `pnpm run check:knowledge` — `AGENTS.md`, `.ai/**/*.md`, `.agents/skills/**/*.md` の参照切れ検出
- `pnpm run check:doc-sync` — 変更ファイルに対するドキュメント同期漏れ検出
- `pnpm run pack:check` — 公開 tarball への非公開ファイル混入確認
