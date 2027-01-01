# Invariants（破壊厳禁の不変条件）

## 1. Public API & SemVer 契約

- `package.json` の `exports` サブパス（`.`, `./oxlint`, `./eslint`, `./spec`, `./biome`, `./biome/*`）を無断で削除・リネームしない。
- `RULE_NAMES` の各ルール ID、`plugin.meta.name`（`'gasalarm'`）、`recommendedRules` のデフォルト重要度、公開 ESTree オプションスキーマ（`allow`, `additionalCalls`）、および Suggestion `messageId` を破壊的に変更しない。
- `src/spec.ts` の公開定数（`UNSUPPORTED_GLOBALS`, `NODE_BUILTINS`, `GAS_TRIGGER_NAMES`, `LOOP_SENSITIVE_APIS`, `GAS_RUN_ILLEGAL_CONSTRUCTOR_SPECS`, `GAS_RUN_ILLEGAL_CONSTRUCTORS`, `GAS_RUN_ILLEGAL_TYPED_ARRAYS`, `LOCK_SERVICE_GETTER_METHODS`, `LOCK_ACQUIRE_METHODS`, `LOCK_RELEASE_METHOD` 等）や各エントリのフィールドを削除・改名しない。
- 既存コードが新規エラーになるルール追加・検知範囲拡大は、ユーザー合意のうえ SemVer 影響を確認してから行う。

## 2. パッケージング・型整合性

- `exports` の条件オブジェクトは必ず `"types"` を `"default"` より先に置く（`tsdown` 出力形式・`publint` 検証通過が必須）。
- `tsdown.config.ts` の `onSuccess()` による `dist/index.d.mts` → `dist/index.d.ts` 複製を維持する（Node/TS 解決互換）。
- `src/` の相対インポートは `.js` 拡張子付きの自己完結パスのみとし、`@/*` 等の非標準パスエイリアスを使わない。
- `sideEffects: false` を維持する。モジュールロード時にファイル I/O やグローバル書き換え等の副作用を持たせず、`src/spec.ts` / `src/biome/helpers.ts` / `src/biome/factories/*` のトップレベル `Map` / `Set` / `nodeKinds` / `.map()` 派生には `/* @__PURE__ */` を付与して Biome JS バンドルのツリーシェイキングを維持する。
- `biome.json` の `files.includes` と `tsconfig.json` の `include` に `scripts` が含まれているため、`scripts/knowledge/*.ts` も型チェック・Biome ルール（シングルクォート、厳密等価 `===` / `!==`）を満たす。

## 3. Tarball クリーン性

- `package.json` の `"files"` は `["dist", "biome-manifest.json", "README.md", "LICENSE"]` のホワイトリストを維持する。
- `AGENTS.md`, `.ai/`, `.agents/`, `CHANGELOG.md`, `scripts/`, `tests/`, `playground/`, 各種設定ファイルが tarball に混入してはならない。
- `package.json` や `tsdown.config.ts` を変更した際は `pnpm run build`（`publint` 含む）と `pnpm run pack:check` を必ず実行する。

## 4. ESTree / Biome JS / Biome GritQL パリティ

- ルール名・件数（13 ルール）・プリセット構成（5 プリセット: `RECOMMENDED_RULE_NAMES` / `BIOME_INFO_RULE_NAMES` / `PRESET_NAMES` / `STRICT_ELEVATED_RULE_SEVERITIES` / `STANDALONE_EXTRA_RULE_NAMES` / `CLIENT_RULE_NAMES`）・重大度・メッセージ主旨・各 API 語彙は `src/spec.ts` を SSoT とし、ESTree 実装（`src/estree/rules/`）・Biome JS プラグイン実装（`src/biome/rules/` → `dist/biome/js/<rule>.js` および `src/biome/strict/` → `dist/biome/js/strict/<rule>.js`）・GritQL 生成（`scripts/generate-biome-plugins.ts` → `dist/biome/rules/<rule>.grit` および `dist/biome/rules/strict/<rule>.grit`）の 3 実装系統に反映する。Biome 出力（JS / GritQL とも）の診断メッセージ先頭には `[gasalarm/<rule>] ` を付与する（`src/biome/diagnostic.ts` / `writeRule` 経由）。
- `@biomejs/runtime` は型チェック専用の `devDependencies` にのみ配置し、`tsdown.config.ts` で `deps.neverBundle: ['@biomejs/runtime/plugin']` と単一ファイルバンドルを設定することでランタイム依存ゼロ（`dependencies` 空）を維持する。
- Biome 2.0〜2.5 互換および Developer Preview フォールバック（`*-grit`）のため、`dist/biome/rules/<rule>.grit`・`dist/biome/rules/strict/<rule>.grit`・`dist/biome/preset*.json`（特に `preset.json` の `./biome` 互換）の出力パスと Biome 2.0+ 互換の GritQL 構文を維持する（2.6+ JS プラグインのみへ移行して 2.0〜2.5 を切り捨てない）。`no-api-in-loop` GritQL 版は CST ループノード＋計算名除外付き関数境界＋直接コールバック引数判定で 4 エンジン一致を維持し、`require-lock-release` GritQL 版は `is_lock_fn_boundary()` でバインディング・`return` 除外・`finally` 解放の判定を同一関数境界内に限定する。GritQL 版の既知制約（`no-unsupported-globals` のローカルシャドーイング／裸識別子エイリアス非対応および `scopeSensitive: true` 対象 `location`/`history` の意図的除外、`no-node-builtins` のコメント挟み込み・`type` 名値インポート・エスケープシーケンス付き指定子（`\146s` 等）のテキスト判定限界、`no-api-in-loop` のシート跨ぎ専用案内・同一ファイル内ヘルパー間接追跡非対応、`no-simple-trigger-*` の同一ファイル間接呼び出し追跡・`Protection` 変数束縛追跡非対応、`no-illegal-gas-run-args` のローカルシャドーイングおよび静的ブラケット記法非対応、`require-lock-release` の取得〜`try` 間未保護文判定（NG-7）・`LockService` シャドーイング非対応）は Biome 2.6+ 標準の JS プラグイン（Tier-1）で解消済み。
- ルール・プリセット変更時は `tests/fixtures/valid.ts` / `tests/fixtures/invalid.ts` と `tests/parity.test.ts` で Oxlint・ESLint・Biome JS・Biome GritQL の 4 系統パリティ、5 プリセットの重要度昇格および ESTree vs Biome の意図的差分契約（`recommended` / `standalone` の `no-simple-trigger-user-identity` は Biome `info`・ESTree 非含有、`strict` / `standalone-strict` / `client` は完全一致）、クロスルール重複排除を検証する。

## 5. セキュリティ

- `scripts/generate-biome-plugins.ts` が組み立てる正規表現（`builtinRegex`）および GritQL 文字列に ReDoS やエスケープ崩れを混入させない。
- `scripts/knowledge/*.ts` は Node.js 標準モジュールのみを使い、外部コマンド呼び出しは `execFileSync`（配列引数・シェル非経由）で安全に行う。
- `.env` / `.npmrc` 等の認証情報ファイルをツールで閲覧・編集しない。

## 6. CI/CD・リリース整合性

- `.github/workflows/ci.yml` は `engines.node`（`>=22.12.0`）と整合する Node.js 22 / 24 / 26 マトリクス（ジョブ名 `CI (Node.js 22)` / `CI (Node.js 24)` / `CI (Node.js 26)`）の全ジョブで `pnpm run ci`・`check:doc-sync`・tarball クリーン性＆必須ファイル存在検証を実行する。
- `.github/workflows/publish.yml` は Node.js 24・OIDC Trusted Publisher（`contents: read`, `id-token: write`, `--provenance --access public --ignore-scripts`）を維持し、`workflow_dispatch` の `dry_run` 既定値を `true`、公開前の tarball クリーン性＆必須ファイル存在検証を必須とする。
- GitHub Actions の外部アクションはワークフロー YAML ではタグ指定とし、`gh actions-lock`（`.github/workflows/actions.lock`）でコミット SHA をロック管理する。
