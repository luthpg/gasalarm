# Architecture

## 1. 全体構成

`@ciderjs/gasalarm` は Google Apps Script (GAS) V8 ランタイム制約を静的検出するリンタープラグインパッケージ。1 つの仕様データ（`src/spec.ts`）から以下の 3 系統を生成・提供する。

1. **ESTree JS プラグイン（Oxlint / ESLint 共通）**: `src/index.ts` → `tsdown` で `dist/index.{mjs,cjs}` と `dist/index.d.{mts,cts}`（＋`dist/index.d.ts` 複製）を出力。
2. **Biome JS プラグイン（Biome 2.6+ 既定）**: `src/biome/rules/*.ts` → `tsdown` でルールごとの単一ファイル ESM `dist/biome/js/<rule>.js` を出力（`src/spec.ts` と `src/biome/helpers.ts` をバンドル内包、`@biomejs/runtime/plugin` のみ外部参照）。
3. **Biome GritQL プラグイン（フォールバック / Biome 2.0〜2.5 互換）**: `scripts/generate-biome-plugins.ts` → `dist/biome/rules/*.grit`・`dist/biome/preset.json`・`biome-manifest.json`（JS 既定＋GritQL `*-grit` の二重登録）を生成。

## 2. モジュール境界

| パス | 責務 | 依存方向 |
| :--- | :--- | :--- |
| `src/spec.ts` | ルール名、推奨／info 集合、非対応グローバル、Node 組み込み、GAS トリガー、シンプルトリガー制限 API、コンテナバインド API、`google.script.run` ビルダーメソッド、ループ内 API の SSoT | 他モジュール非依存 |
| `src/estree/types.ts` | 最小限の ESTree 型定義（`AstNode`, `RuleContext`, `RuleModule`）と `isShadowedInScope` / `isValueScopeVariable` | 外部依存なし |
| `src/estree/helpers.ts` | ESTree 共通ヘルパー（静的文字列抽出、AST 走査、トップレベル関数収集、`Protection` 由来判定、シンプルトリガー制限 API 分類） | `src/spec.ts`, `src/estree/types.ts` |
| `src/estree/rules/*.ts` | 13 ルールの ESTree 個別実装 | `src/spec.ts`, `src/estree/{types,helpers}.ts` のみ |
| `src/biome/ast-helpers.ts` | Biome JS プラグイン用の軽量 AST/Semantic 走査・ノード同定ヘルパー（`spec.ts` 非依存でツリーシェイキング維持） | `@biomejs/runtime/plugin`, `src/biome/helpers.ts` |
| `src/biome/diagnostic.ts` | Biome JS プラグイン共通の `[gasalarm/<rule>] ` プレフィックス付き診断報告ヘルパー（`reportBiomeDiagnostic`） | `@biomejs/runtime/plugin`, `src/spec.ts` |
| `src/biome/helpers.ts` | Biome JS プラグイン用 CST/Semantic 判定ヘルパー（`isValueShadowed`, `unwrapParenthesized`, `decodeJsStringLiteral` 等） | `@biomejs/runtime/plugin`, `src/spec.ts` |
| `src/biome/simple-trigger-helpers.ts` | Biome JS プラグイン用シンプルトリガー関数収集・間接呼び出し追跡・`Protection` 由来判定ヘルパー | `@biomejs/runtime/plugin`, `src/spec.ts`, `src/biome/helpers.ts` |
| `src/biome/rules/*.ts` | 13 ルールの Biome v2.6 JS プラグイン個別実装（および `src/biome/strict/*.ts` 4 種） | `@biomejs/runtime/plugin`, `src/spec.ts`, `src/biome/*.ts` |
| `src/index.ts` | `rules`, `recommendedRules`, `strictRules`, `standaloneRules`, `standaloneStrictRules`, `clientRules`, `plugin`, `default`, `spec`, 型再エクスポート | `src/estree/**`, `src/spec.ts` |
| `scripts/generate-biome-plugins.ts` | GritQL ファイル群、`preset*.json`（5 種）、および二重構成 `biome-manifest.json` のビルド時生成 | `node:fs`, `node:path`, `src/spec.ts` |

## 3. 対応ランタイム・依存方針

- **パッケージ実行環境**: Node.js `>=22.12.0`、`type: "module"`。
- **Biome サポート範囲**: `>= 2.0`（2.6+ は `biome-manifest.json` 経由で JS プラグイン既定＋`*-grit` フォールバック、2.0〜2.5 は `dist/biome/rules/*.grit` の直接パス指定をサポート）。
- **ランタイム依存**: ゼロ（`dependencies` / `peerDependencies` なし）。ESLint / Oxlint 固有パッケージへ依存せず、Biome JS プラグインが参照する `@biomejs/runtime/plugin` は Biome 実行時に組み込み提供されるため `devDependencies` のみに配置する。
- **ビルド・検証ツール（`devDependencies`）**: `tsdown`, `tsx`, `typescript`, `@biomejs/biome`, `@biomejs/runtime`, `oxlint`, `publint`, `vitest`, `@vitest/coverage-v8`, `@types/node`。
- **インポート規約**: `src/` および `scripts/` からの相対インポートには `.js` 拡張子を付与する（例: `../../spec.js`）。非標準エイリアス（`@/*` 等）は使用しない。

## 4. ビルド成果物（`dist/`）

- `dist/index.mjs` / `dist/index.cjs`（ESM / CJS）
- `dist/index.d.mts` / `dist/index.d.cts` / `dist/index.d.ts`（型定義）
- `dist/spec.mjs` / `dist/spec.cjs` / `dist/spec.d.mts` / `dist/spec.d.cts`
- `dist/biome/js/<rule>.js`（`RULE_NAMES` の 13 ファイル＋`strict/` 4 ファイル、単一ファイル ESM、`@biomejs/runtime/plugin` のみ外部参照）
- `dist/biome/preset*.json`（`resolutionKind: "config"` による相対解決対応、5 プリセットの GritQL プラグイン群）
- `dist/biome/rules/<rule>.grit`（`RULE_NAMES` の 13 ファイル＋`strict/` 4 ファイル、GritQL フォールバック / 2.0〜2.5 互換）
- `biome-manifest.json`（Biome 2.6+ パッケージマニフェスト：JS 既定＋`*-grit` フォールバック、5 プリセット）
