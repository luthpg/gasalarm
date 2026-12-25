# Pitfalls: Workflow & CI

### Doc-Sync 比較のための `fetch-depth: 0`

- **NG**: GitHub Actions（`.github/workflows/ci.yml`）でシャロークローン（`fetch-depth: 1`）のまま `check-doc-sync --ci` を実行する。
- **OK**: `actions/checkout` に `fetch-depth: 0` を設定し、`--base` ブランチとの差分比較を成立させる。
- **理由**: 共通祖先コミットが取得できず `git diff` が失敗するため。
- **参照**: `.github/workflows/ci.yml`, `scripts/knowledge/check-doc-sync.ts`

### ワークフロー権限の最小化と検証順序

- **NG**: ビルドやテストだけで足りるワークフローに過剰な `permissions: write-all` を付与する。
- **OK**: 最小権限（CI は `contents: read`、公開は `contents: read` + `id-token: write` の OIDC Trusted Publisher + `--provenance --access public --ignore-scripts`）を明示し、Node.js 24 / 26 マトリクスで `lint` → `typecheck` → `build`（`publint`）→ `test` → `check:knowledge` → `check:doc-sync` → `pack:check` の順で検証する。外部アクションは YAML 側をタグ指定とし、`gh actions-lock`（`.github/workflows/actions.lock`）で SHA をロック管理する。
- **理由**: サプライチェーンリスクを下げつつ、未ビルド `dist/` 起因の誤検知を防ぐため。
- **参照**: `.github/workflows/ci.yml`, `.github/workflows/publish.yml`, `.github/workflows/actions.lock`, `.ai/testing.md`, `package.json`

### 初回コミット前の git 状態

- **NG**: まだコミットがない状態で `git diff origin/main...HEAD` が必ず成功すると仮定する。
- **OK**: `check-doc-sync.ts` は `HEAD` や `--base` が未存在のときも `git status --porcelain` ベースで安全に処理する。
- **理由**: 立ち上げ直後のリポジトリでも検証スクリプトがクラッシュしないようにするため。
- **参照**: `scripts/knowledge/check-doc-sync.ts`
