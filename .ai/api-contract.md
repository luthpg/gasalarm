# API Contract

## 1. パッケージ エントリポイント（`package.json` `exports`）

| サブパス | 実体 | 用途 |
| :--- | :--- | :--- |
| `.` | `dist/index.{mjs,cjs}` / `dist/index.d.{mts,cts}` | Oxlint / ESLint 共通デフォルト・名前付きエクスポート |
| `./oxlint` | 同上 | Oxlint `jsPlugins` 用明示エントリ |
| `./eslint` | 同上 | ESLint Flat Config 用明示エントリ |
| `./spec` | `dist/spec.{mjs,cjs}` / `dist/spec.d.{mts,cts}` | ルール定義データ・定数の直接参照 |
| `./biome` | `dist/biome/preset.json` | Biome 2.6+ `extends` 用 `recommended` プリセット設定（`resolutionKind: "config"` 付き） |
| `./biome/*` | `dist/biome/rules/*` | 個別 GritQL ルールファイル（`<rule>.grit` / `strict/<rule>.grit`、Biome 2.0〜2.5 の直接パス指定互換） |

ルートマニフェスト: `biome-manifest.json`（Biome 2.6+ 向け。標準の Biome JS プラグインとして `@ciderjs/gasalarm/presets/{recommended,strict,standalone,client}`・`@ciderjs/gasalarm/<rule>`・`@ciderjs/gasalarm/<rule>-strict` を公開し、GritQL フォールバックとして `@ciderjs/gasalarm/presets/{recommended,strict,standalone,client}-grit`・`@ciderjs/gasalarm/<rule>-grit`・`@ciderjs/gasalarm/<rule>-strict-grit` および `@ciderjs/gasalarm/configs/{recommended,strict,standalone,client}` を併設）。Biome サポート範囲は `>= 2.0`（2.6+ は JS プラグイン標準＋GritQL フォールバック、2.0〜2.5 は `dist/biome/rules/*.grit` 直接指定）。

ルート互換フィールド: `main: dist/index.cjs`, `module: dist/index.mjs`, `types: dist/index.d.mts`（`tsdown.config.ts` が `dist/index.d.ts` も複製生成）。npm 公開物ホワイトリスト（`files`）: `dist`, `biome-manifest.json`, `README.md`, `LICENSE`。

## 2. `src/index.ts` エクスポート

- **型**: `AstNode`, `RuleContext`, `RuleFix`, `RuleFixer`, `RuleModule`, `RuleSuggestion`, `SourceCodeLike`
- **名前空間**: `spec`（`src/spec.ts` の全エクスポート）
- **定数**:
  - `rules: Record<string, RuleModule>` — 12 ルールのマップ
  - `recommendedRules: Record<string, 'error' | 'warn'>` — `RECOMMENDED_RULE_NAMES`（9 ルール）の推奨設定（`no-simple-trigger-user-identity`, `no-container-bound-api`, `no-illegal-gas-run-args` は ESTree では非含有）
  - `strictRules: Record<string, 'error' | 'warn'>` — `recommendedRules` をベースに `no-api-in-loop`・`no-top-level-side-effects` を `'error'` へ昇格し、`no-simple-trigger-user-identity` を `'warn'` で有効化（計 10 ルール）
  - `standaloneRules: Record<string, 'error' | 'warn'>` — `recommendedRules` に `no-container-bound-api: 'error'` を追加（計 10 ルール）
  - `clientRules: Record<string, 'error' | 'warn'>` — `no-illegal-gas-run-args: 'error'`（計 1 ルール）
  - `plugin`（および `default`）— `{ meta: { name: 'gasalarm' }, rules, configs: { recommended, strict, standalone, client } }`（`meta.version` はハードコードしない）

## 3. ルール・プリセット一覧（計 12 ルール・4 プリセット）

| Rule ID | 種別 | `recommended` | `strict` | `standalone` | `client` | 主な検出対象・ESTree オプション / Suggestion |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| `gasalarm/no-unsupported-globals` | `problem` | `error` | `error` | `error` | — | `fetch`, `setTimeout`, `WebSocket`, `URL`, `TextEncoder`, `crypto`, `structuredClone`, `AbortController`, `AbortSignal`, `Headers`, `Request`, `Response`, `queueMicrotask`, `process`, `Buffer`, `document`, `localStorage`, `sessionStorage`, `indexedDB`, `HTMLElement`, `Worker`, `BroadcastChannel`, `MessageChannel` 等の Web/DOM/Node.js グローバル 44 種（`UNSUPPORTED_GLOBALS`）。GAS V8 実機で利用可能な `WebAssembly` および ES2024 メソッド（`Object.groupBy` / `Map.groupBy` / `Promise.withResolvers`）は意図的に対象外。`typeof` ガード・型注釈・型クエリ（`TSTypeQuery`）・`import type` は除外。**ESTree オプション**: `[{ allow?: string[] }]`。**ESTree Suggestion（`hasSuggestions: true`）**: `suggestUrlFetchApp` (`fetch(url)`), `suggestBase64Encode` (`btoa(str)`), `suggestBase64Decode` (`atob(x)`), `suggestGetUuid` (`crypto.randomUUID()`), `suggestJsonDeepClone` (`structuredClone(x)`), `suggestDateNow` (`performance.now()`)（いずれも置換先グローバルがシャドーイングされていない単一引数／0 引数呼び出しのみ提案） |
| `gasalarm/no-node-builtins` | `problem` | `error` | `error` | `error` | — | `node:*` および `NODE_BUILTINS` の `import` / `export ... from` / `import()` / `require()`（文字列リテラルおよびタグなし・置換なしテンプレートリテラル対応、`import type` / `export type` は除外） |
| `gasalarm/no-private-fields` | `problem` | `error` | `error` | `error` | — | `#private` クラスフィールド・メソッド（`static #field` も本ルールに一本化） |
| `gasalarm/no-static-class-fields` | `problem` | `error` | `error` | `error` | — | `static field = ...` クラスプロパティ宣言（`static #field` および `static accessor` は除外して重複排除） |
| `gasalarm/no-async-trigger` | `problem` | `error` | `error` | `error` | — | `async` 指定の `doGet`, `doPost`, `onOpen`, `onEdit`, `onInstall`, `onSelectionChange`, `onFormSubmit`（関数宣言・アロー関数・関数式）。`google.script.run` から呼ばれる一般公開 `async` 関数は実機で解決値が返却されるため意図的に対象外 |
| `gasalarm/no-api-in-loop` | `suggestion` | `warn` | `error` | `warn` | — | 全ループ文（`for` / `for...of` / `for...in` / `for await` / `while` / `do...while`、計算プロパティ名含む）や配列反復メソッド（`ARRAY_ITERATION_METHODS`）の直接コールバック引数内の 1:1 バッチ対応 GAS Range/Sheet API 11 種（`LOOP_SENSITIVE_APIS`、直接呼び出し対象）。**ESTree オプション**: `[{ allow?: string[], additionalCalls?: Array<string \| { name: string; suggestion?: string }> }]`（`additionalCalls` 登録名のみメソッド呼び出し `obj.fn()`・裸関数呼び出し `fn()` の双方を検出）。Biome 出力（JS / GritQL とも全 12 ルール）はメッセージ先頭に `[gasalarm/<rule>] ` を付与 |
| `gasalarm/no-unsupported-syntax` | `problem` | `error` | `error` | `error` | — | GAS V8 非対応の 7 構文（top-level `await` / `for await...of`、動的 `import()`［`NODE_BUILTINS` / `node:*` 除外］、`import.meta`、`static { ... }`、`accessor`、`using` / `await using`、RegExp `v` フラグ） |
| `gasalarm/no-top-level-side-effects` | `suggestion` | `warn` | `error` | `warn` | — | 関数・クラス外のトップレベル GAS サービス呼び出し（`TOP_LEVEL_SENSITIVE_SERVICES`）。チェーン起点 1 件のみ報告 |
| `gasalarm/no-simple-trigger-restricted-api` | `problem` | `error` | `error` | `error` | — | シンプルトリガー 3 種（`onOpen`, `onEdit`, `onSelectionChange`）内の `AuthMode.LIMITED` 制限・機能不全 API（ESTree / Biome JS は同一ファイル内ヘルパー間接呼び出し追跡および `Protection` 由来 `addEditor` 等除外に対応） |
| `gasalarm/no-simple-trigger-user-identity` | `suggestion` | Biome: `info` / ESTree: — | `warn` | Biome: `info` / ESTree: — | — | シンプルトリガー 3 種内の `Session.getActiveUser()` / `Session.getEffectiveUser()`（間接呼び出し追跡対応）および `<e>.user` 参照（外部共同編集者でサイレント空文字となる罠の通知） |
| `gasalarm/no-container-bound-api` | `problem` | — | — | `error` | — | スタンドアロン GAS 非互換のコンテナバインド専用 API（`CONTAINER_BOUND_APIS`） |
| `gasalarm/no-illegal-gas-run-args` | `problem` | — | — | — | `error` | クライアント側 `google.script.run` 終端 RPC 呼び出し引数での `new Date()`・関数式・アロー関数・メソッド記法・`BigInt`（`1n` / `-1n` / `~1n` / `BigInt()`）・`new Map()`・`new Set()`・`RegExp`（`/re/` / `new RegExp()` / `RegExp()`）・TypedArray 12 種（`new` / `.from()` / `.of()`）（`GAS_RUN_BUILDER_METHODS` や `.toISOString()` / `[...new Set(xs)]` / `[...new Uint8Array(buf)]` 等のスプレッド変換は除外。ただし `BigInt64Array` / `BigUint64Array` はスプレッドでも `bigint` を生成するため報告）。**ESTree `messageId`**: `illegalDate`, `illegalFunction`, `illegalBigInt`, `illegalCollection`, `illegalRegExp`, `illegalTypedArray` |

## 4. `src/spec.ts` 公開データ

- `PLUGIN_NAME` (`'gasalarm'`), `RULE_NAMES`, `RECOMMENDED_RULE_NAMES`, `BIOME_INFO_RULE_NAMES`, `PRESET_NAMES`, `STRICT_ELEVATED_RULE_SEVERITIES`, `STANDALONE_EXTRA_RULE_NAMES`, `CLIENT_RULE_NAMES`, `GasalarmRuleName`, `GasalarmPresetName`
- `UNSUPPORTED_GLOBALS`, `UNSUPPORTED_GLOBAL_MAP`, `UnsupportedGlobalSpec`, `UnsupportedGlobalUsage`
- `NODE_BUILTINS`, `NODE_BUILTIN_SET`
- `GAS_TRIGGER_NAMES`, `GAS_TRIGGER_SET`
- `LOOP_SENSITIVE_APIS`, `LOOP_SENSITIVE_API_MAP`, `LoopSensitiveApiSpec`
- `ARRAY_ITERATION_METHODS`, `ARRAY_ITERATION_METHOD_SET`
- `TOP_LEVEL_SENSITIVE_SERVICES`, `TOP_LEVEL_SENSITIVE_SERVICE_SET`
- `SIMPLE_TRIGGER_NAMES`, `SIMPLE_TRIGGER_SET`
- `SIMPLE_TRIGGER_RESTRICTED_SERVICES`, `SIMPLE_TRIGGER_RESTRICTED_SERVICE_SET`
- `SIMPLE_TRIGGER_RESTRICTED_METHODS`, `SIMPLE_TRIGGER_RESTRICTED_METHOD_MAP`, `SimpleTriggerRestrictedMethodSpec`
- `SIMPLE_TRIGGER_RESTRICTED_UI_METHODS`, `SIMPLE_TRIGGER_RESTRICTED_UI_METHOD_SET`
- `SIMPLE_TRIGGER_SHARING_METHODS`, `SIMPLE_TRIGGER_SHARING_METHOD_SET`, `PROTECTION_COLLIDING_SHARING_METHODS`, `PROTECTION_COLLIDING_SHARING_METHOD_SET`, `PROTECTION_CHAINABLE_METHODS`, `PROTECTION_CHAINABLE_METHOD_SET`
- `SIMPLE_TRIGGER_UNRELIABLE_SESSION_METHODS`, `SIMPLE_TRIGGER_UNRELIABLE_SESSION_METHOD_SET`
- `CONTAINER_BOUND_APIS`, `CONTAINER_BOUND_API_MAP`, `ContainerBoundApiSpec`
- `GAS_RUN_BUILDER_METHODS`, `GAS_RUN_BUILDER_METHOD_SET`, `GAS_RUN_ILLEGAL_CONSTRUCTOR_SPECS`, `GAS_RUN_ILLEGAL_CONSTRUCTOR_MAP`, `GAS_RUN_ILLEGAL_CONSTRUCTORS`, `GAS_RUN_ILLEGAL_CONSTRUCTOR_SET`, `GasRunIllegalConstructorSpec`, `GasRunIllegalConstructorKind`, `GAS_RUN_ILLEGAL_TYPED_ARRAYS`, `GAS_RUN_ILLEGAL_TYPED_ARRAY_SET`, `GAS_RUN_BIGINT_TYPED_ARRAYS`, `GAS_RUN_BIGINT_TYPED_ARRAY_SET`, `GAS_RUN_TYPED_ARRAY_FACTORY_METHODS`, `GAS_RUN_TYPED_ARRAY_FACTORY_METHOD_SET`

## 5. 非推奨・破壊的変更ポリシー

- 公開サブパス・ルール ID・定数名の削除・互換破壊はユーザー明示合意のうえでメジャー/破壊リリースとして扱い、`README.md` と本ファイルを同時更新する。
- 新規ルール追加や `UNSUPPORTED_GLOBALS` / `NODE_BUILTINS` への追加は、既存利用者の lint 失敗に繋がりうるため影響範囲を明示する。
