# Pitfalls: Workflow & CI

### Doc-Sync 比較のための `fetch-depth: 0`

- **NG**: GitHub Actions（`.github/workflows/ci.yml`）でシャロークローン（`fetch-depth: 1`）のまま `check-doc-sync --ci` を実行する。
- **OK**: `actions/checkout` に `fetch-depth: 0` を設定し、`--base` ブランチとの差分比較を成立させる。
- **理由**: 共通祖先コミットが取得できず `git diff` が失敗するため。
- **参照**: `.github/workflows/ci.yml`, `scripts/knowledge/check-doc-sync.ts`

### ワークフロー権限の最小化と検証順序

- **NG**: ビルドやテストだけで足りるワークフローに過剰な `permissions: write-all` を付与する。また `Check doc-sync` や `Verify npm tarball hygiene` を `if: matrix.node-version == 24` のように特定バージョン固定で限定したり、`publish.yml` の手動実行（`workflow_dispatch`）を既定で本番公開にしてしまう。
- **OK**: 最小権限（CI は `contents: read`、公開は `contents: read` + `id-token: write` の OIDC Trusted Publisher + `--provenance --access public --ignore-scripts`、`workflow_dispatch` の `dry_run` は既定 `true`）を明示し、`engines.node`（`>=22.12.0`）と整合する Node.js 22 / 24 / 26 マトリクスの全ジョブで `lint` → `typecheck` → `build`（`publint`）→ `test` → `check:knowledge` → `check:doc-sync` → tarball クリーン性・必須ファイル存在検証（禁止ファイル非混入 + `LICENSE`/`README.md`/`biome-manifest.json` 全参照先/`dist/*` 存在確認）を実行する（公開前にも同一 tarball 検証を実行）。外部アクションは YAML 側をタグ指定とし、`gh actions-lock`（`.github/workflows/actions.lock`）で SHA をロック管理する。
- **理由**: サプライチェーンリスク・誤公開リスクを下げつつ未ビルド `dist/` や欠損ファイル公開を防ぎ、`engines.node` 下限と将来バージョン更新時の検証継続性を担保するため。
- **参照**: `.github/workflows/ci.yml`, `.github/workflows/publish.yml`, `.github/workflows/actions.lock`, `.ai/testing.md`, `package.json`

### 初回コミット前の git 状態

- **NG**: まだコミットがない状態で `git diff origin/main...HEAD` が必ず成功すると仮定する。
- **OK**: `check-doc-sync.ts` は `HEAD` や `--base` が未存在のときも `git status --porcelain` ベースで安全に処理する。
- **理由**: 立ち上げ直後のリポジトリでも検証スクリプトがクラッシュしないようにするため。
- **参照**: `scripts/knowledge/check-doc-sync.ts`
