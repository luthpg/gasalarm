# Pitfalls: Public API & SemVer

### `src/spec.ts` 変更は公開契約・検知範囲に直結する

- **NG**: `UNSUPPORTED_GLOBALS`、`NODE_BUILTINS`、`GAS_TRIGGER_NAMES`、`LOOP_SENSITIVE_APIS` への追加・削除を軽微修正として無断で行う。
- **OK**: 既存利用者の lint が新たに落ちる可能性（または検知漏れ）を評価し、合意のうえ `README.md` と `.ai/api-contract.md` を同期する。
- **理由**: リンタープラグインではルール語彙の増減そのものが挙動・契約の破壊的変更になりうるため。
- **参照**: `src/spec.ts`, `.ai/api-contract.md`

### `RULE_NAMES` と既定重要度・メッセージの変更

- **NG**: `RULE_NAMES` の ID、`recommendedRules` の `'error'` / `'warn'`、`PLUGIN_NAME`（`'gasalarm'`）を互換移行なしに変える。
- **OK**: 変更時は利用者の設定ファイル（`oxlint.config.ts`, `biome.json`, ESLint 設定）への影響を明示して承認を得る。
- **理由**: 既存設定でルール未検出エラーや CI の予期せぬ失敗を引き起こすため。
- **参照**: `src/index.ts`, `README.md`

### Biome 出力パス `./biome/*` の安定性

- **NG**: `dist/biome/rules/<rule>.grit` や `dist/biome/preset.json` のパス構造を変える。
- **OK**: `scripts/generate-biome-plugins.ts` と `package.json` の `exports["./biome"]` / `exports["./biome/*"]`、`README.md` を一貫して保つ。
- **理由**: 利用者が `node_modules/@ciderjs/gasalarm/dist/biome/rules/*.grit` を直接指定しているため。
- **参照**: `scripts/generate-biome-plugins.ts`, `README.md`
