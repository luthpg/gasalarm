# API Contract

## 1. パッケージ エントリポイント（`package.json` `exports`）

| サブパス | 実体 | 用途 |
| :--- | :--- | :--- |
| `.` | `dist/index.{mjs,cjs}` / `dist/index.d.{mts,cts}` | Oxlint / ESLint 共通デフォルト・名前付きエクスポート |
| `./oxlint` | 同上 | Oxlint `jsPlugins` 用明示エントリ |
| `./eslint` | 同上 | ESLint Flat Config 用明示エントリ |
| `./spec` | `dist/spec.{mjs,cjs}` / `dist/spec.d.{mts,cts}` | ルール定義データ・定数の直接参照 |
| `./biome` | `dist/biome/preset.json` | Biome 2.6+ `extends` 用プリセット設定（`resolutionKind: "config"` 付き） |
| `./biome/*` | `dist/biome/rules/*` | 個別 GritQL ルールファイル（`<rule>.grit`、Biome 2.0〜2.5 の直接パス指定互換） |

ルートマニフェスト: `biome-manifest.json`（Biome 2.6+ 向け。標準の Biome JS プラグインとして `@ciderjs/gasalarm/presets/recommended`・`@ciderjs/gasalarm/<rule>` を公開し、GritQL フォールバックとして `@ciderjs/gasalarm/presets/recommended-grit`・`@ciderjs/gasalarm/<rule>-grit` および `@ciderjs/gasalarm/configs/recommended` を併設）。Biome サポート範囲は `>= 2.0`（2.6+ は JS プラグイン標準＋GritQL フォールバック、2.0〜2.5 は `dist/biome/rules/*.grit` 直接指定）。

ルート互換フィールド: `main: dist/index.cjs`, `module: dist/index.mjs`, `types: dist/index.d.mts`（`tsdown.config.ts` が `dist/index.d.ts` も複製生成）。

## 2. `src/index.ts` エクスポート

- **型**: `AstNode`, `RuleContext`, `RuleModule`
- **名前空間**: `spec`（`src/spec.ts` の全エクスポート）
- **定数**:
  - `rules: Record<string, RuleModule>` — 6 ルールのマップ
  - `recommendedRules: Record<string, 'error' | 'warn'>` — `gasalarm/<rule>` キーの推奨設定
  - `plugin`（および `default`）— `{ meta: { name: 'gasalarm' }, rules, configs: { recommended: { rules: recommendedRules } } }`（`meta.version` はハードコードしない）

## 3. ルール一覧

| Rule ID | 種別 | 既定重要度 | 主な検出対象 |
| :--- | :--- | :--- | :--- |
| `gasalarm/no-unsupported-globals` | `problem` | `error` | `fetch`, `setTimeout`, `WebSocket`, `URL`, `TextEncoder`, `crypto`, `process`, `Buffer` 等の Web/Node.js グローバル（`UNSUPPORTED_GLOBALS`）。`typeof` ガードは除外 |
| `gasalarm/no-node-builtins` | `problem` | `error` | `node:*` および `NODE_BUILTINS` の `import` / `export ... from` / `import()` / `require()`（`import type` / `export type` は除外、bare `'sqlite'`・`'test'` は対象外で `node:sqlite`・`node:test` のみ対象） |
| `gasalarm/no-private-fields` | `problem` | `error` | `#private` クラスフィールド・メソッド |
| `gasalarm/no-static-class-fields` | `problem` | `error` | `static field = ...` クラスプロパティ宣言 |
| `gasalarm/no-async-trigger` | `problem` | `error` | `async` 指定の `doGet`, `doPost`, `onOpen`, `onEdit`, `onInstall`, `onSelectionChange`, `onFormSubmit`（関数宣言・アロー関数・関数式） |
| `gasalarm/no-api-in-loop` | `suggestion` | `warn` | ループや配列反復メソッド（`ARRAY_ITERATION_METHODS`）内の `getValue`, `setValue`, `getFormula`, `setFormula`, `appendRow` 等（`LOOP_SENSITIVE_APIS`） |

## 4. `src/spec.ts` 公開データ

- `PLUGIN_NAME` (`'gasalarm'`), `RULE_NAMES`, `GasalarmRuleName`
- `UNSUPPORTED_GLOBALS`, `UNSUPPORTED_GLOBAL_MAP`, `UnsupportedGlobalSpec`, `UnsupportedGlobalUsage`
- `NODE_BUILTINS`, `NODE_BUILTIN_SET`
- `GAS_TRIGGER_NAMES`, `GAS_TRIGGER_SET`
- `LOOP_SENSITIVE_APIS`, `LOOP_SENSITIVE_API_MAP`, `LoopSensitiveApiSpec`
- `ARRAY_ITERATION_METHODS`, `ARRAY_ITERATION_METHOD_SET`

## 5. 非推奨・破壊的変更ポリシー

- 公開サブパス・ルール ID・定数名の削除・互換破壊はユーザー明示合意のうえでメジャー/破壊リリースとして扱い、`README.md` と本ファイルを同時更新する。
- 新規ルール追加や `UNSUPPORTED_GLOBALS` / `NODE_BUILTINS` への追加は、既存利用者の lint 失敗に繋がりうるため影響範囲を明示する。
