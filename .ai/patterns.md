# Patterns（内部設計パターン）

## 1. ESTree ルール実装パターン

- 各ルールは `src/estree/rules/<kebab-name>.ts` に 1 ファイル 1 ルールで配置し、`RuleModule` 型で `export const <camelName>: RuleModule` する。
- 検出対象の語彙・リストはルール内にハードコードせず、必ず `src/spec.ts` の `Map` / `Set`（`UNSUPPORTED_GLOBAL_MAP`, `NODE_BUILTIN_SET`, `GAS_TRIGGER_SET`, `LOOP_SENSITIVE_API_MAP`）を参照する。
- AST ノードのプロパティ参照は `AstNode` からの狭い型ガード（`typeof name === 'string'`, `node.type === 'Identifier'` 等）で行い、`as unknown as` を使わない。

## 2. スコープシャドウイング判定

- `no-unsupported-globals` は `src/estree/types.ts` の `isShadowedInScope(context, node, name)` を使い、ローカル変数・引数でシャドウされた識別子を誤検知しない。
- `context.sourceCode?.getScope?.(node)` の挙動は Oxlint / ESLint 間で差が出うるため、オプショナルチェーンと `try/catch` で安全にフォールバックする。

## 3. Biome JS プラグイン実装パターン

- 各ルールは `src/biome/rules/<kebab-name>.ts` に 1 ファイル 1 ルールで配置し、`@biomejs/runtime/plugin` の `defineRule` を **named export**（`export const <camelName> = defineRule(...)`）する。
- `tsdown.config.ts` が `src/biome/rules/*.ts` を 1 ルール = 1 単一ファイル ESM（`dist/biome/js/<kebab-name>.js`）としてバンドルし、`src/spec.ts` や `src/biome/helpers.ts` を内包したうえで `@biomejs/runtime/plugin` のみを `deps.neverBundle` で外部参照のまま残す（Biome `boa` ランタイムはローカル相対 import 解決に依存しない単一ファイル構成とする）。
- `registerDiagnostic(element, severity, message)` の severity は Biome ランタイム規約の `'error' | 'warning' | 'information' | 'hint'` を使用する（`'warn'` / `'info'` ではない）。
- スコープシャドウイング判定には `semantic: true` を有効にし、`src/biome/helpers.ts` の `isValueShadowed(semantic, node)` で `type` / `interface` / `importType` / `generic` 宣言を除外して値バインディングのみを判定する。トップレベルの関数宣言（hoisted binding）のスコープ判定には `model.scopeHoistedTo(binding.syntax()) ?? binding.scope()`、宣言ノードからの逆引きには `model.asBinding(identBinding)` を使用する。
- Biome CST の `.parent` は `JS_CALL_ARGUMENT_LIST` 等のリストコンテナノードを経由するため、親構造判定時はリストノードの介在を考慮する。また、ノード参照は呼び出しごとに新規ラッパーを返すため、オブジェクト同一性（`Set<AnyJsAstNode>` や `a === b`）に依存しない判定を行う。

## 4. Biome GritQL 生成パターン

- `scripts/generate-biome-plugins.ts` は `src/spec.ts` の配列から `dist/biome/rules/<name>.grit`・`dist/biome/preset.json`・`biome-manifest.json` を生成する。
- 各 `.grit` ファイルは先頭に `language js(typescript);` を置き、`register_diagnostic(span = $node, message = "...", severity = "error" | "warn" | "info")` を呼ぶ。
- GritQL の `r"..."` 正規表現はノード文字列全体へのフルマッチであり、複合条件は括弧ではなく `and { ... }` を使用する。
- `no-node-builtins` の `builtinRegex` は `NODE_BUILTINS` を `|` 連結して組み立てるため、ドットや特殊文字を含めない前提を保つ。

## 5. コーディング規約（Biome 準拠）

- シングルクォート（`quoteStyle: 'single'`）、スペースインデント。
- 厳密等価（`===` / `!==`）を必須とし、nullish 比較のみ `== null` / `!= null` を許容。
- 相対インポートは `.js` 拡張子を付与する。

## 6. ゼロ依存スクリプトパターン

- `scripts/knowledge/*.ts` は `node:child_process`, `node:fs`, `node:path` 等の Node.js 標準モジュールのみで実装し、`tsx` で実行する。
- 外部プロセス起動は `execFileSync`（配列引数）を使い、シェル文字列連結によるインジェクションやクォート崩れを防ぐ。
