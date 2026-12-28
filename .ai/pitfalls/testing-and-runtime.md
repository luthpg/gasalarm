# Pitfalls: Testing & Runtime

### ESTree 側と Biome GritQL 側の検出範囲差

- **NG**: 片側（ESTree または GritQL）だけを更新して完了とみなす。
- **OK**: 以下の既知の表現差は GritQL の表現力上限として当面許容する（将来 Biome の JS プラグインが正式安定化した段階で解消を検討）。変更時は両系統と `tests/parity.test.ts` を確認する。
  - `no-unsupported-globals`: ESTree は `Identifier`・`globalThis.X`・`global.X`＋スコープシャドウ判定。GritQL は呼び出し / `new` / `process.$prop` / `Buffer.$prop` / `globalThis.X` パターン。
  - `no-node-builtins`: ESTree は `export ... from` と `import()` も検査。GritQL は `import` と `require()` のみ。
  - `no-async-trigger`: ESTree は `FunctionExpression` や非 `const` 宣言も検査。GritQL は `async function` と `const ... = async (...) =>`。
  - `no-api-in-loop`: ESTree は `reduceRight` / `flatMap` / `some` / `every` / `find` / `findIndex` も検査。GritQL は `forEach` / `map` / `reduce` / `filter` のみ。
- **理由**: Oxlint / ESLint と Biome で意図しないパリティ欠落が起きるのを防ぐため。
- **参照**: `src/estree/rules/`, `scripts/generate-biome-plugins.ts`, `tests/parity.test.ts`

### 未ビルド `dist/` に対するテスト実行

- **NG**: `src/` や `scripts/generate-biome-plugins.ts` を編集後、`pnpm run test` だけ実行して満足する。
- **OK**: 必ず `pnpm run build` 後に `pnpm run test`（または `pnpm run ci`）を実行する。
- **理由**: `tests/parity.test.ts` は `dist/index.mjs` と `dist/biome/` を参照するため、古いビルド結果をテストしてしまう。
- **参照**: `tests/parity.test.ts`, `.ai/testing.md`

### リンター間の `sourceCode.getScope` API 差異

- **NG**: `context.sourceCode.getScope(node)` の存在や戻り値構造を無防備に前提にする。
- **OK**: `src/estree/types.ts` の `isShadowedInScope` のようにオプショナルチェーンと `try/catch` フォールバックを維持する。
- **理由**: Oxlint と ESLint で実行時スコープ API が異なる場合でもクラッシュさせないため。
- **参照**: `src/estree/types.ts`

### GAS シンプルトリガー（`AuthMode.LIMITED`）の実測境界と `Protection.addEditor` 衝突

- **NG**: シンプルトリガー制限を「`PropertiesService` 禁止」「`MailApp.getRemainingDailyQuota` 許可」「`ScriptApp.getOAuthToken` 許可」「`addEditor` 一律禁止」「`Session.getActiveUser()` 例外送出」といった推測で実装する。
- **OK**: 2026-12-28 の実機 47 実行検証に基づき以下を契約として守る。
  - `PropertiesService` / `CacheService` / `LockService`（Script / Document / User 全 9 ストア R/W）・`Maps`・`Ui.alert` / `prompt` / `createMenu`・`Browser.*`・`toast`・`ScriptApp.getScriptId` / `getAuthorizationInfo` は許可。
  - `MailApp` は `getRemainingDailyQuota` を含め全面禁止、`ScriptApp.getOAuthToken` は認可後でも常時空文字を返すため禁止、`SpreadsheetApp.openById` / `openByUrl` はバインド先自身に対しても拒否のため禁止。
  - `addEditor` / `addEditors` / `removeEditor` / `removeEditors` は `Protection`（`.protect()` / `.getProtections()` 由来）では認可通過するため除外し、ファイル共有変更のみを検出する。
  - `Session.getActiveUser()` / `getEffectiveUser()` と `<e>.user` は別アカウント共同編集者発火時に例外を投げず空文字 `""` を返すサイレント罠のため、別ルール `no-simple-trigger-user-identity`（Biome `info` / ESTree オプトイン）へ分離する。
- **理由**: GAS 公式ドキュメントの記載が粗く、推測でルールを広げると誤検知を招き、逆に `getOAuthToken` や `MailApp.getRemainingDailyQuota`・外部共同編集者の空文字返却を見落とすため。
- **参照**: `src/spec.ts`, `src/estree/rules/no-simple-trigger-restricted-api.ts`, `src/biome/rules/no-simple-trigger-restricted-api.ts`, `src/estree/rules/no-simple-trigger-user-identity.ts`
