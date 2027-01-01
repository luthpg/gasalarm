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

ルートマニフェスト: `biome-manifest.json`（Biome 2.6+ 向け。標準の Biome JS プラグインとして `@ciderjs/gasalarm/presets/{recommended,strict,standalone,standalone-strict,client}`・`@ciderjs/gasalarm/<rule>`・`@ciderjs/gasalarm/<rule>-strict` を公開し、GritQL フォールバックとして `@ciderjs/gasalarm/presets/{recommended,strict,standalone,standalone-strict,client}-grit`・`@ciderjs/gasalarm/<rule>-grit`・`@ciderjs/gasalarm/<rule>-strict-grit` および `@ciderjs/gasalarm/configs/{recommended,strict,standalone,standalone-strict,client}` を併設）。Biome サポート範囲は `>= 2.0`（2.6+ は JS プラグイン標準＋GritQL フォールバック、2.0〜2.5 は `dist/biome/rules/*.grit` 直接指定）。

ルート互換フィールド: `main: dist/index.cjs`, `module: dist/index.mjs`, `types: dist/index.d.mts`（`tsdown.config.ts` が `dist/index.d.ts` も複製生成）。npm 公開物ホワイトリスト（`files`）: `dist`, `biome-manifest.json`, `README.md`, `LICENSE`（`CHANGELOG.md` はリポジトリ管理のみ・tarball 非同梱）。

## 2. `src/index.ts` エクスポート

- **型**: `AstNode`, `RuleContext`, `RuleFix`, `RuleFixer`, `RuleModule`, `RuleSuggestion`, `SourceCodeLike`
- **名前空間**: `spec`（`src/spec.ts` の全エクスポート）
- **定数**:
  - `rules: Record<string, RuleModule>` — 13 ルールのマップ
  - `recommendedRules: Record<string, 'error' | 'warn'>` — `RECOMMENDED_RULE_NAMES`（10 ルール）の推奨設定（`no-simple-trigger-user-identity`, `no-container-bound-api`, `no-illegal-gas-run-args` は ESTree では非含有）
  - `strictRules: Record<string, 'error' | 'warn'>` — `recommendedRules` をベースに `no-api-in-loop`・`no-top-level-side-effects`・`require-lock-release` を `'error'` へ昇格し、`no-simple-trigger-user-identity` を `'warn'` で有効化（計 11 ルール）
  - `standaloneRules: Record<string, 'error' | 'warn'>` — `recommendedRules` に `no-container-bound-api: 'error'` を追加（計 11 ルール）
  - `standaloneStrictRules: Record<string, 'error' | 'warn'>` — `strictRules` に `no-container-bound-api: 'error'` を追加（計 12 ルール）
  - `clientRules: Record<string, 'error' | 'warn'>` — `no-illegal-gas-run-args: 'error'`（計 1 ルール）
  - `plugin`（および `default`）— `{ meta: { name: 'gasalarm' }, rules, configs: { recommended, strict, standalone, standaloneStrict, client } }`（`meta.version` はハードコードしない）

## 3. ルール・プリセット一覧（計 13 ルール・5 プリセット）

| Rule ID | 種別 | `recommended` | `strict` | `standalone` | `standalone-strict` | `client` | 主な検出対象・ESTree オプション / Suggestion |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| `gasalarm/no-unsupported-globals` | `problem` | `error` | `error` | `error` | `error` | — | `fetch`, `setTimeout`, `WebSocket`, `URL`, `TextEncoder`, `crypto`, `structuredClone`, `AbortController`, `AbortSignal`, `Headers`, `Request`, `Response`, `queueMicrotask`, `process`, `Buffer`, `document`, `localStorage`, `sessionStorage`, `indexedDB`, `HTMLElement`, `Worker`, `BroadcastChannel`, `MessageChannel`, `location`（`scopeSensitive`）, `history`（`scopeSensitive`）等の Web/DOM/Node.js グローバル 46 種（`UNSUPPORTED_GLOBALS`）。`scopeSensitive: true` は Tier-1（Oxlint / ESLint / Biome JS）のみで検出し、Biome GritQL からは誤検知防止のため除外。GAS V8 実機で利用可能な `WebAssembly` および ES2024 メソッド（`Object.groupBy` / `Map.groupBy` / `Promise.withResolvers`）は意図的に対象外。`typeof` ガード・型注釈・型クエリ（`TSTypeQuery`）・`import type` は除外。**ESTree オプション**: `[{ allow?: string[] }]`。**ESTree Suggestion（`hasSuggestions: true`）**: `suggestUrlFetchApp` (`fetch(url)`), `suggestBase64Encode` (`btoa(str)`), `suggestBase64Decode` (`atob(x)`), `suggestGetUuid` (`crypto.randomUUID()`), `suggestJsonDeepClone` (`structuredClone(x)`), `suggestDateNow` (`performance.now()`) |
| `gasalarm/no-node-builtins` | `problem` | `error` | `error` | `error` | `error` | — | `node:*` および `NODE_BUILTINS` の `import` / `export ... from` / `import()` / `require()`（文字列リテラルおよびタグなし・置換なしテンプレートリテラル対応、`import type` / `export type` は除外） |
| `gasalarm/no-private-fields` | `problem` | `error` | `error` | `error` | `error` | — | `#private` クラスフィールド・メソッド（`static #field` も本ルールに一本化） |
| `gasalarm/no-static-class-fields` | `problem` | `error` | `error` | `error` | `error` | — | `static field = ...` クラスプロパティ宣言（`static #field` および `static accessor` は除外して重複排除） |
| `gasalarm/no-async-trigger` | `problem` | `error` | `error` | `error` | `error` | — | `async` 指定の `doGet`, `doPost`, `onOpen`, `onEdit`, `onInstall`, `onSelectionChange`, `onFormSubmit`（関数宣言・アロー関数・関数式）。`google.script.run` から呼ばれる一般公開 `async` 関数は実機で解決値が返却されるため意図的に対象外 |
| `gasalarm/no-api-in-loop` | `suggestion` | `warn` | `error` | `warn` | `error` | — | 全ループ文（`for` / `for...of` / `for...in` / `for await` / `while` / `do...while`、計算プロパティ名含む）や配列反復メソッド（`ARRAY_ITERATION_METHODS`）の直接コールバック引数内の 1:1 バッチ対応 GAS Range/Sheet API 42 種（`LOOP_SENSITIVE_APIS`）。Tier-1（ESTree / Biome JS）は `*.getSheets()` 由来シート跨ぎ走査の専用メッセージ分岐（`getCrossSheetLoopSuggestion`：定数インデックス `[0]` / `.at(0)` は通常案内、`values.batchGet` 提案は値・数式リード限定）および同一ファイル内トップレベルヘルパー間接追跡（相互再帰ガード・最大 3 段・厳格な構文実行境界モデルで非静的クラスフィールド初期化子等を除外し計算済みキーは走査）に対応。**ESTree オプション**: `[{ allow?: string[], additionalCalls?: Array<string \| { name: string; suggestion?: string }> }]`（`messageId`: `apiInLoop`, `indirectApiInLoop`）。Biome 出力（JS / GritQL とも全 13 ルール）はメッセージ先頭に `[gasalarm/<rule>] ` を付与 |
| `gasalarm/no-unsupported-syntax` | `problem` | `error` | `error` | `error` | `error` | — | GAS V8 非対応の 7 構文（top-level `await` / `for await...of`、動的 `import()`［`NODE_BUILTINS` / `node:*` 除外］、`import.meta`、`static { ... }`、`accessor`、`using` / `await using`、RegExp `v` フラグ） |
| `gasalarm/no-top-level-side-effects` | `suggestion` | `warn` | `error` | `warn` | `error` | — | 関数・クラス外のトップレベル GAS サービス呼び出し（`TOP_LEVEL_SENSITIVE_SERVICES`）。チェーン起点 1 件のみ報告 |
| `gasalarm/no-simple-trigger-restricted-api` | `problem` | `error` | `error` | `error` | `error` | — | シンプルトリガー 3 種（`onOpen`, `onEdit`, `onSelectionChange`）内の `AuthMode.LIMITED` 制限・機能不全 API（ESTree / Biome JS は同一ファイル内ヘルパー間接呼び出し追跡および `Protection` 由来 `addEditor` 等除外に対応） |
| `gasalarm/no-simple-trigger-user-identity` | `suggestion` | Biome: `info` / ESTree: — | `warn` | Biome: `info` / ESTree: — | `warn` | — | シンプルトリガー 3 種内の `Session.getActiveUser()` / `Session.getEffectiveUser()`（間接呼び出し追跡対応）および `<e>.user` 参照（外部共同編集者でサイレント空文字となる罠の通知） |
| `gasalarm/no-container-bound-api` | `problem` | — | — | `error` | `error` | — | スタンドアロン GAS 非互換のコンテナバインド専用 API（`CONTAINER_BOUND_APIS`） |
| `gasalarm/no-illegal-gas-run-args` | `problem` | — | — | — | — | `error` | クライアント側 `google.script.run` 終端 RPC 呼び出し引数での `new Date()`・関数式・アロー関数・メソッド記法・`BigInt`（`1n` / `-1n` / `~1n` / `BigInt()`）・`new Map()`・`new Set()`・`RegExp`（`/re/` / `new RegExp()` / `RegExp()`）・TypedArray 12 種（`new` / `.from()` / `.of()`）（スプレッド変換除外、`BigInt64Array` / `BigUint64Array` はスプレッドでも報告）。**ESTree `messageId`**: `illegalDate`, `illegalFunction`, `illegalBigInt`, `illegalCollection`, `illegalRegExp`, `illegalTypedArray` |
| `gasalarm/require-lock-release` | `suggestion` | `warn` | `error` | `warn` | `error` | — | `LockService.getScriptLock()` / `getUserLock()` / `getDocumentLock()` の `tryLock()` / `waitLock()` に対する `try ... finally` 内 `releaseLock()` 解放漏れ検出（直接チェーン禁止、ファクトリ関数 `return lock`・`hasLock()` のみ・独自ミューテックス許容。Tier-1 は `const` エイリアス正規化、`tryLock` 限定の真偽値 `if` / 短絡 RHS ガード、`catch` 節での `finally` 保護継承、単一宣言子制約、取得〜`try` 間の未保護文および `LockService` シャドーイングに対応）。**ESTree `messageId`**: `directChainLockAcquire`, `missingLockRelease` |

## 4. `src/spec.ts` 公開データ

- `PLUGIN_NAME` (`'gasalarm'`), `RULE_NAMES`, `RECOMMENDED_RULE_NAMES`, `BIOME_INFO_RULE_NAMES`, `PRESET_NAMES`, `STRICT_ELEVATED_RULE_SEVERITIES`, `STANDALONE_EXTRA_RULE_NAMES`, `CLIENT_RULE_NAMES`, `GasalarmRuleName`, `GasalarmPresetName`
- `UNSUPPORTED_GLOBALS`, `UNSUPPORTED_GLOBAL_MAP`, `UnsupportedGlobalSpec`, `UnsupportedGlobalUsage`
- `NODE_BUILTINS`, `NODE_BUILTIN_SET`
- `GAS_TRIGGER_NAMES`, `GAS_TRIGGER_SET`
- `LOOP_SENSITIVE_APIS`, `LOOP_SENSITIVE_API_MAP`, `LoopSensitiveApiSpec`, `getCrossSheetLoopSuggestion`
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
- `LOCK_SERVICE_NAME`, `LOCK_SERVICE_GETTER_METHODS`, `LOCK_SERVICE_GETTER_METHOD_SET`, `LOCK_ACQUIRE_METHODS`, `LOCK_ACQUIRE_METHOD_SET`, `LOCK_RELEASE_METHOD`

## 5. v1.0.0 凍結契約範囲・対応バージョン・非推奨ポリシー

### 5.1 v1.x SemVer 凍結対象（破壊的変更にはメジャーリリースが必要）

- **パッケージ `exports` サブパス**: `.`, `./oxlint`, `./eslint`, `./spec`, `./biome`, `./biome/*` およびルート互換フィールド（`main`, `module`, `types`）。
- **`biome-manifest.json`（`version: 1`）**: 公開プリセット ID（`presets/{recommended,strict,standalone,standalone-strict,client}` および `*-grit`）、個別ルール ID（`<rule>`, `<rule>-strict`, `*-grit`）、および `configs/{recommended,strict,standalone,standalone-strict,client}`。
- **`./biome` および `./biome/*`**: `dist/biome/preset.json` と `dist/biome/rules/<rule>.grit` / `dist/biome/rules/strict/<rule>.grit` のファイルパスおよび Biome 2.0+ 互換の GritQL 構文。
- **ルール・プリセット契約**: 全 13 ルール ID（`gasalarm/*`）、5 プリセット名およびデフォルト重要度（`recommended` / `standalone` における `no-simple-trigger-user-identity` の Biome `info` vs ESTree 非含有という意図的差分を含む）、ESTree オプションスキーマ（`allow`, `additionalCalls`）、ESTree Suggestion `messageId`。
- **`./spec` 公開 API**: 既存の公開定数名・型名・エクスポート関数シグネチャ（`getCrossSheetLoopSuggestion` 等）・仕様オブジェクトの既存プロパティ名と型。

### 5.2 非破壊的変更（マイナー / パッチで変更可能）

- 新規ルール・新規プリセット・`UNSUPPORTED_GLOBALS` / `NODE_BUILTINS` / `LOOP_SENSITIVE_APIS` 等へのエントリ追加（ただし既存利用者の lint 失敗に繋がる拡充はユーザー合意のうえ影響範囲を明示しマイナー以上とする）。
- 診断メッセージ文面の改善（Biome の `[gasalarm/<rule>] ` プレフィックスは維持）および誤検知・検出漏れ修正。
- `dist/` 内部チャンク名（`dist/spec-*.mjs`, `dist/rolldown-runtime-*.mjs` 等、`exports` / `biome-manifest.json` 非公開の内部ファイル）。

### 5.3 対応バージョンマトリクス

| ランタイム / ツール | サポート範囲 | CI 検証対象・備考 |
| :--- | :--- | :--- |
| **Node.js** | `>=22.12.0` | CI マトリクス: Node.js 22 / 24 / 26 |
| **Oxlint** | `>=1.44.0`（`1.99.x` 検証済） | Tier-1 フル機能（スコープ解析・間接追跡・オプション・Suggestion・`oxlint.config.ts`。`jsPlugins` は `1.19.0`、`oxlint.config.ts` は `1.43.0`、`suggestions` は `1.44.0` で導入。`oxlint.config.ts` の標準読み込みには Node.js `>=22.18.0` または `>=24` が必要、`22.12–22.17` では `oxlint.config.mjs` または `.oxlintrc.json` を使用） |
| **ESLint** | `>=9` Flat Config（`10.x` 検証済） | Tier-1 フル機能（TS 解析に `typescript-eslint` 使用時は TS 6 系が必要） |
| **Biome `>=2.6`** | `biome-manifest.json` 既定 JS プラグイン + `*-grit` フォールバック | Tier-1 フル機能（JS プラグインは Biome Developer Preview API 依存、障害時は `*-grit` へ切替可能） |
| **Biome `2.0 – 2.5`** | `dist/biome/rules/*.grit` 直接参照（Tier-2 GritQL） | 構文ベース検出（GritQL 既知制約あり） |
| **TypeScript** | `6.x` / `7.x`（`tsgo`） | `bundler` / `node16` 双方の型解決を検証済み |

