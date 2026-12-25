# Architecture

## 1. 全体構成

`@ciderjs/gasalarm` は Google Apps Script (GAS) V8 ランタイム制約を静的検出するリンタープラグインパッケージ。1 つの仕様データ（`src/spec.ts`）から以下の 2 系統を生成・提供する。

1. **ESTree JS プラグイン（Oxlint / ESLint 共通）**: `src/index.ts` → `tsdown` で `dist/index.{mjs,cjs}` と `dist/index.d.{mts,cts}`（＋`dist/index.d.ts` 複製）を出力。
2. **Biome GritQL プラグイン**: `scripts/generate-biome-plugins.ts` → `dist/biome/rules/*.grit` と `dist/biome/preset.json` を生成。

## 2. モジュール境界

| パス | 責務 | 依存方向 |
| :--- | :--- | :--- |
| `src/spec.ts` | ルール名、非対応グローバル、Node 組み込み、GAS トリガー、ループ内 API の SSoT | 他モジュール非依存 |
| `src/estree/types.ts` | 最小限の ESTree 型定義（`AstNode`, `RuleContext`, `RuleModule`）と `isShadowedInScope` | 外部依存なし |
| `src/estree/rules/*.ts` | 6 ルール個別実装 | `src/spec.ts`, `src/estree/types.ts` のみ |
| `src/index.ts` | `rules`, `recommendedRules`, `plugin`, `default`, `spec`, 型再エクスポート | `src/estree/**`, `src/spec.ts` |
| `scripts/generate-biome-plugins.ts` | GritQL ファイル群と `preset.json` のビルド時生成 | `node:fs`, `node:path`, `src/spec.ts` |

## 3. 対応ランタイム・依存方針

- **パッケージ実行環境**: Node.js `>=22.12.0`、`type: "module"`。
- **Biome サポート範囲**: `>= 2.0`（2.6+ は `biome-manifest.json` / `preset.json` による解決、2.0〜2.5 は `dist/biome/rules/*.grit` の直接パス指定をサポート）。
- **ランタイム依存**: ゼロ（`dependencies` / `peerDependencies` なし）。ESLint / Oxlint 固有パッケージへ依存せず、最小 AST 型を自前定義する。
- **ビルド・検証ツール（`devDependencies`）**: `tsdown`, `tsx`, `typescript`, `@biomejs/biome`, `oxlint`, `publint`, `vitest`, `@vitest/coverage-v8`, `@types/node`。
- **インポート規約**: `src/` および `scripts/` からの相対インポートには `.js` 拡張子を付与する（例: `../../spec.js`）。非標準エイリアス（`@/*` 等）は使用しない。

## 4. ビルド成果物（`dist/`）

- `dist/index.mjs` / `dist/index.cjs`（ESM / CJS）
- `dist/index.d.mts` / `dist/index.d.cts` / `dist/index.d.ts`（型定義）
- `dist/spec.mjs` / `dist/spec.cjs` / `dist/spec.d.mts` / `dist/spec.d.cts`
- `dist/biome/preset.json`（`resolutionKind: "config"` による相対解決対応）
- `dist/biome/rules/<rule>.grit`（`RULE_NAMES` の 6 ファイル）
- `biome-manifest.json`（Biome 2.6+ パッケージマニフェスト）
