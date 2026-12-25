# Pitfalls: Config & Docs

### `file:///` 絶対パスの混入禁止

- **NG**: `AGENTS.md`, `.ai/`, `.agents/skills/`, `README.md` にローカル絶対パス（`file:///` スキーム）を書く。
- **OK**: リポジトリ内リンクは常に相対パス（例: `./invariants.md`, `src/spec.ts`）で書く。
- **理由**: 他環境や GitHub 上でリンク切れとなり、`check:knowledge` の検証対象にも悪影響が出るため。
- **参照**: `scripts/knowledge/check-knowledge-refs.ts`

### `biome.json` と `tsconfig.json` の対象範囲

- **NG**: `scripts/` 配下のスクリプトにダブルクォートや `any`、緩い等価（`==`）を混ぜる、または `tests/fixtures/` を検査対象に含める。
- **OK**: `scripts/knowledge/*.ts` も Biome ルール（シングルクォート、厳密等価 `===` / `!==`）と strict TypeScript を守る。`tests/fixtures/` は意図的な違反コードを含むため除外を維持する。
- **理由**: `biome.json` と `tsconfig.json` がどちらも `scripts` を含み、`tests/fixtures` を除外しているため。
- **参照**: `biome.json`, `tsconfig.json`

### Doc-Sync 対象と責務分離

- **NG**: `AGENTS.md` にルール一覧や手順詳細を重複記述して 100 行を超える。
- **OK**: 詳細は `.ai/` または `.agents/skills/` に分離し、`AGENTS.md` は 1 行リンクのみに留める。
- **理由**: 常時ロードされるトークン量を抑え、更新漏れ（二重管理）を防ぐため。
- **参照**: `AGENTS.md`, `.ai/workflows/doc-sync.md`
