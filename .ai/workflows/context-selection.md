# Context Selection（2 段階オンデマンド読み込み）

## 1. 手順

1. 応答着手時に以下のマトリクスからタスク種別に該当する最小限の `.ai/` ファイルだけを読む。
2. 応答冒頭で「**【タスク種別】〇〇（参照: `.ai/...`）**」を宣言する。
3. `.ai/pitfalls.md` の逆引き索引はキーワードが不明なときだけ確認し、全 `.ai/` を一括読み込みしない。

## 2. タスク種別マトリクス

| タスク種別 | 参照先 |
| :--- | :--- |
| 新機能・Public API 追加 / 変更（`src/spec.ts`, `src/index.ts`, ルール追加） | `.ai/api-contract.md`, `.ai/architecture.md`, `.ai/invariants.md`, `.ai/pitfalls/public-api-semver.md` |
| 内部実装・リファクタリング（`src/estree/**`, `scripts/generate-biome-plugins.ts`） | `.ai/architecture.md`, `.ai/patterns.md`, `.ai/invariants.md` |
| ビルド・梱包・型定義・`exports`（`tsdown.config.ts`, `package.json`） | `.ai/invariants.md`, `.ai/pitfalls/packaging-and-types.md` |
| テスト・パリティ検証（`tests/**`） | `.ai/testing.md`, `.ai/pitfalls/testing-and-runtime.md` |
| CI / リリース設計相談 | `.ai/invariants.md`, `.ai/pitfalls/workflow-ci.md` |
| 外部レビュー対応 | `.ai/invariants.md`, `.ai/pitfalls/review-and-guardrails.md` |
| Git / PR / シェル操作 | `.agents/skills/pr-and-git-workflow/SKILL.md`, `.ai/pitfalls/environment-shell.md` |
| ドキュメント・設定（`README.md`, `biome.json`, `tsconfig.json`） | `.ai/pitfalls/config-and-docs.md`, `.ai/workflows/doc-sync.md` |
