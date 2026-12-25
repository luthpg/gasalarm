# Doc-Sync Gate（ドキュメント同期手順）

## 1. 4 ステップ手順

1. **変更確認**: `pnpm run check:doc-sync` で変更ファイルと同期候補ドキュメントを検出する。
2. **差分確認**: `REQUIRED` 対象に仕様・契約の乖離がないか確認し、必要な更新だけ最小限に加える。
3. **リンク検証**: `pnpm run check:knowledge` を実行し、相対リンク・実在パス切れが 0 件であることを確認する。
4. **最終報告**: 同期したドキュメントと、更新不要と判断した場合はその理由を簡潔に記載する。

## 2. 同期マトリクス（`scripts/knowledge/check-doc-sync.ts` と一致）

| 変更対象 | 区分 | 同期対象ドキュメント |
| :--- | :--- | :--- |
| `package.json`, `src/index.ts`, `src/spec.ts` | `REQUIRED` | `README.md`, `.ai/api-contract.md`, `.ai/invariants.md` |
| `src/estree/**`, `scripts/generate-biome-plugins.ts` | `RECOMMENDED` | `.ai/architecture.md`, `.ai/patterns.md` |
| `tsconfig.json`, `tsdown.config.ts`, `biome.json`, `vitest.config.ts` | `REQUIRED` | `.ai/invariants.md`, `.ai/pitfalls/packaging-and-types.md` |
| `tests/**` | `CHECK_IF_SPEC_CHANGED` | `.ai/testing.md` |
| `.github/workflows/*.yml` | `REQUIRED` | `.ai/pitfalls/workflow-ci.md` |

## 3. 注意点

- GitHub Actions（`.github/workflows/ci.yml`）の Node 24 ジョブで `pnpm run check:doc-sync -- --base ... --ci` が自動実行される。ローカルでもコミット前ゲートとして `pnpm run check:doc-sync` を実行する。
- 初回コミット前（`HEAD` 未存在）や指定 `--base` が未存在の環境では、スクリプトは未追跡・作業ツリー変更のみを対象に安全にフォールバックする。
