---
name: pr-and-git-workflow
description: Git branch naming, Conventional Commits, PR checklist, and Human-in-the-Loop merge gates for @ciderjs/gasalarm.
---

# PR & Git Workflow

## 1. ブランチ運用・HitL ゲート

- `main` への直接コミット・プッシュを禁止する。
- 最新 `origin/main` から目的別ブランチを切る（`feat/...`, `fix/...`, `refactor/...`, `docs/...`, `chore/...`）。
- **AI による PR 独断マージ禁止**: PR 作成と検証結果の報告までで停止し、人間のレビュー・手動マージ（または明示承認）を待つ。
- **リモート状態変更コマンドの単独実行**: `gh pr merge`・`gh release create` 等を閲覧コマンド（`gh pr view` 等）と連結せず、明示承認後に単独実行する。

## 2. コミット規約（Conventional Commits）

- 形式: `<type>(<scope>): <summary>`
- 例: `feat(spec): add ...`, `fix(biome): align gritql ...`, `docs(ai): update ...`
- 長文メッセージは UTF-8 の一時ファイル経由で `git commit -F <file>` を使い、完了後に一時ファイルを削除する。

## 3. コミット・PR 前の必須チェック

1. `pnpm run ci`（`lint`, `typecheck`, `build`（`publint` 含む）, `test`, `check:knowledge`）
2. `pnpm run check:doc-sync`
3. `pnpm run pack:check`（公開 tarball が `dist/` と `README.md` のみであることを確認）

## 4. Windows PowerShell 実行注意点

- PowerShell 5.1 では `&&` / `||` や POSIX コマンド（`rm -rf`, `grep` 等）を使わず、`;` と `$LASTEXITCODE` 確認および PowerShell コマンドレットを使用する。
- PR 本文などの長文は UTF-8 一時ファイルへ書き出し、`gh pr create --body-file <file>` で渡してから削除する。

## 5. レビュー対応

- 指摘を受けた際は即座に実装を書き換えず、妥当性確認・修正方針・影響範囲を整理して合意を得る。
- 採用・見送りいずれの場合も、判断根拠を添えてコメントで返信する。
