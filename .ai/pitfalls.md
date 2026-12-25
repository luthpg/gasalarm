# Pitfalls Index（落とし穴一覧・逆引き索引）

## 1. ドメイン別一覧

| ドメイン | ファイル | 主な内容 |
| :--- | :--- | :--- |
| レビュー・ガードレール | [`.ai/pitfalls/review-and-guardrails.md`](./pitfalls/review-and-guardrails.md) | 独断マージ禁止、HitL、SSoT/KISS、`as unknown as` 禁止、非標準エイリアス禁止 |
| パッケージング・型定義 | [`.ai/pitfalls/packaging-and-types.md`](./pitfalls/packaging-and-types.md) | ESM/CJS dual-package、`types` 条件順序、`index.d.ts` 複製、`files` 漏れ |
| Public API / SemVer | [`.ai/pitfalls/public-api-semver.md`](./pitfalls/public-api-semver.md) | 暗黙の破壊的変更、`spec.ts` 変更影響、既定重要度・メッセージ契約 |
| テスト・ランタイム | [`.ai/pitfalls/testing-and-runtime.md`](./pitfalls/testing-and-runtime.md) | ESTree / GritQL の検出範囲差、未ビルド `dist/`、スコープ API 差異 |
| ワークフロー・CI | [`.ai/pitfalls/workflow-ci.md`](./pitfalls/workflow-ci.md) | `fetch-depth: 0`、権限最小化、ローカル検証順序 |
| 環境・シェル | [`.ai/pitfalls/environment-shell.md`](./pitfalls/environment-shell.md) | Windows PowerShell 5.1/7 のコマンド連結・クォート・UTF-8 注意点 |
| 設定・ドキュメント | [`.ai/pitfalls/config-and-docs.md`](./pitfalls/config-and-docs.md) | `file:///` 禁止、`biome.json` 対象範囲、Doc-Sync 責務分離 |

## 2. キーワード逆引き索引

- **`exports` / `publint` / `.d.ts` / `files` / tarball**: `packaging-and-types.md`
- **SemVer / `RULE_NAMES` / `UNSUPPORTED_GLOBALS` / 破壊的変更**: `public-api-semver.md`
- **GritQL / ESTree パリティ / `dist/` / `getScope` / `valid.ts`**: `testing-and-runtime.md`
- **PR マージ / 外部レビュー / `as unknown as` / `@/*`**: `review-and-guardrails.md`
- **PowerShell / `&&` / 文字化け**: `environment-shell.md`
- **`file:///` / `biome.json` / `tsconfig.json` / Markdown**: `config-and-docs.md`
- **`fetch-depth: 0` / CI / リリース権限**: `workflow-ci.md`
