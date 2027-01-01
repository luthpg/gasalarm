# @ciderjs/gasalarm

Linter plugins for **Google Apps Script (GAS) V8 runtime constraints** — built for **Oxlint**, **ESLint**, and **Biome**.

Catches Web/Node.js API hallucinations, GAS V8 syntax errors, and performance anti-patterns statically before `clasp push`.

## Rules

| Rule | `recommended` | `strict` | `standalone` | `standalone-strict` | `client` | Description |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| `gasalarm/no-unsupported-globals` | `error` | `error` | `error` | `error` | — | Disallows 46 Web/DOM/Node.js globals unavailable in GAS V8 (`fetch`, `setTimeout`, `WebSocket`, `URL`, `TextEncoder`, `crypto`, `structuredClone`, `AbortController`, `AbortSignal`, `Headers`, `Request`, `Response`, `queueMicrotask`, `process`, `Buffer`, `document`, `localStorage`, `sessionStorage`, `indexedDB`, `HTMLElement`, `Worker`, `BroadcastChannel`, `MessageChannel`, plus scope-sensitive `location` and `history` in Tier-1 engines; `WebAssembly` and ES2024 methods such as `Object.groupBy` / `Map.groupBy` / `Promise.withResolvers` are available in GAS V8 and intentionally allowed, along with `typeof` guards, type annotations, and `import type`). **ESTree**: supports `{ allow?: string[] }` option and safe replacement suggestions |
| `gasalarm/no-node-builtins` | `error` | `error` | `error` | `error` | — | Disallows importing/re-exporting/requiring `node:*` or Node.js built-in modules (`fs`, `path`, `crypto`, etc.; `import type` / `export type` are allowed) |
| `gasalarm/no-private-fields` | `error` | `error` | `error` | `error` | — | Disallows `#private` class fields/methods (unsupported in GAS V8; also owns `static #field` without duplicating `no-static-class-fields`) |
| `gasalarm/no-static-class-fields` | `error` | `error` | `error` | `error` | — | Disallows `static field = ...` declarations (unsupported in GAS V8; `static #field` is handled by `no-private-fields` and `static accessor` by `no-unsupported-syntax` to avoid duplicate diagnostics) |
| `gasalarm/no-async-trigger` | `error` | `error` | `error` | `error` | — | Disallows `async` on GAS trigger/web-app entrypoints (`doGet`, `doPost`, `onOpen`, `onEdit`, `onInstall`, `onSelectionChange`, `onFormSubmit`), which expect synchronous return values. General exported `async` server functions called via `google.script.run` resolve normally to `withSuccessHandler` and are intentionally allowed |
| `gasalarm/no-api-in-loop` | `warn` | `error` | `warn` | `error` | — | Flags calls to 42 GAS `Range`/`Sheet` APIs with 1:1 batch equivalents (`getValue`/`setValue`, `getDisplayValue`, `getFormula`/`setFormula`, `getFormulaR1C1`/`setFormulaR1C1`, `getBackground`/`setBackground`, `getBackgroundObject`/`setBackgroundObject`, `getFontColor`/`setFontColor`, `getFontColorObject`/`setFontColorObject`, `getNumberFormat`/`setNumberFormat`, `getNote`/`setNote`, `getDataValidation`/`setDataValidation`, `getFontWeight`/`setFontWeight`, `getFontStyle`/`setFontStyle`, `getFontSize`/`setFontSize`, `getFontFamily`/`setFontFamily`, `getFontLine`/`setFontLine`, `getRichTextValue`/`setRichTextValue`, `getTextStyle`/`setTextStyle`, `getHorizontalAlignment`/`setHorizontalAlignment`, `getVerticalAlignment`/`setVerticalAlignment`, `getWrapStrategy`/`setWrapStrategy`, `appendRow`; APIs without 2D batch equivalents such as `clearContent()` / `setColumnWidth()` are intentionally excluded) inside all loop statements (`for`, `for...of`, `for...in`, `for await`, `while`, `do...while`, including computed member names) and direct array iteration callbacks. Tier-1 engines (Oxlint / ESLint / Biome JS) also recognize cross-sheet `getSheets()` scans (excluding constant indices like `sheets[0]` / `sheets.at(0)`, emitting `values.batchGet` only for value/formula reads and `getSheetById()` caching for other getters) and track same-file helper functions up to depth 3 using lexical execution boundaries (**ESTree**: supports `{ allow?: string[], additionalCalls?: Array<string \| { name: string; suggestion?: string }> }`) |
| `gasalarm/no-unsupported-syntax` | `error` | `error` | `error` | `error` | — | Disallows syntax unsupported in GAS V8: top-level `await` / `for await...of`, dynamic `import()` (excluding Node built-ins handled by `no-node-builtins`), `import.meta`, class `static { ... }` blocks, `accessor` fields, `using` / `await using`, and RegExp `v` flag |
| `gasalarm/no-top-level-side-effects` | `warn` | `error` | `warn` | `error` | — | Flags top-level GAS service calls (`PropertiesService`, `SpreadsheetApp`, `CacheService`, etc.) executed outside functions on every trigger invocation |
| `gasalarm/no-simple-trigger-restricted-api` | `error` | `error` | `error` | `error` | — | Disallows APIs rejected or non-functional under `AuthMode.LIMITED` inside simple triggers (`onOpen`, `onEdit`, `onSelectionChange`), including same-file helper call-graph tracking (`openById`, `UrlFetchApp`, `DriveApp`, `GmailApp`, `MailApp`, `ScriptApp.getOAuthToken`, `Ui.showSidebar`, file sharing methods excluding `Protection.addEditor`, etc.) |
| `gasalarm/no-simple-trigger-user-identity` | Biome: `info` / ESTree: — | `warn` | Biome: `info` / ESTree: — | `warn` | — | Flags `Session.getActiveUser()` / `Session.getEffectiveUser()` (with same-file helper tracking) and `<e>.user` inside simple triggers where external collaborators silently get empty strings (`""`). Biome emits `info` in `recommended`/`standalone` (exits `0` even with `--error-on-warnings`) and promotes to `warn` in `strict`/`standalone-strict`; Oxlint/ESLint opt in via `strict`/`standaloneStrict` or explicit config |
| `gasalarm/no-container-bound-api` | — | — | `error` | `error` | — | Disallows container-bound GAS APIs (`getActiveSpreadsheet`, `getUi`, `getDocumentProperties`, etc.) for standalone GAS projects |
| `gasalarm/no-illegal-gas-run-args` | — | — | — | — | `error` | Disallows passing non-serializable values (`new Date()`, functions/methods, `BigInt` literals/`BigInt()`, `new Map()`, `new Set()`, `RegExp` literals/`RegExp()`, and TypedArrays such as `Uint8Array` / `BigInt64Array` — directly or nested in objects/arrays) to client-side `google.script.run` calls, which throw synchronous `TypeError`/`Error` in GAS HtmlService. Spread conversions such as `[...new Set(xs)]` / `[...new Uint8Array(buf)]` are allowed (except `BigInt64Array` / `BigUint64Array`) |
| `gasalarm/require-lock-release` | `warn` | `error` | `warn` | `error` | — | Requires `LockService.getScriptLock()` / `getUserLock()` / `getDocumentLock()` locks acquired via `tryLock()` or `waitLock()` to be stored in a variable and released with `releaseLock()` inside an immediately protected `try ... finally` block (allows `const` alias release, short-circuit RHS inline `tryLock` guards, `catch`-block `finally` inheritance, factory functions returning the lock, `hasLock()` checks, and non-`LockService` custom mutexes; rejects boolean-`if` guards on `void`-returning `waitLock()` and multi-declarator statements in Tier-1) |

## Presets

All 5 presets are available across **Oxlint**, **ESLint**, **Biome JS (2.6+ default)**, and **Biome GritQL (`*-grit` fallback)**:

| Preset | Purpose | Oxlint / ESLint | Biome 2.6+ (JS default) | Biome 2.6+ (GritQL fallback) |
| :--- | :--- | :--- | :--- | :--- |
| `recommended` | Default container-bound GAS server preset (safe for existing projects) | `recommendedRules` / `configs.recommended` | `@ciderjs/gasalarm/presets/recommended` | `@ciderjs/gasalarm/presets/recommended-grit` |
| `strict` | Strict container-bound preset: promotes `no-api-in-loop`, `no-top-level-side-effects` & `require-lock-release` to `error`, and `no-simple-trigger-user-identity` to `warn` | `strictRules` / `configs.strict` | `@ciderjs/gasalarm/presets/strict` | `@ciderjs/gasalarm/presets/strict-grit` |
| `standalone` | Default standalone GAS preset (`recommended` + `no-container-bound-api`: `error`) | `standaloneRules` / `configs.standalone` | `@ciderjs/gasalarm/presets/standalone` | `@ciderjs/gasalarm/presets/standalone-grit` |
| `standalone-strict` | Strict standalone GAS preset (`strict` + `no-container-bound-api`: `error`) | `standaloneStrictRules` / `configs.standaloneStrict` | `@ciderjs/gasalarm/presets/standalone-strict` | `@ciderjs/gasalarm/presets/standalone-strict-grit` |
| `client` | Browser / HtmlService frontend (`no-illegal-gas-run-args`: `error`) | `clientRules` / `configs.client` | `@ciderjs/gasalarm/presets/client` | `@ciderjs/gasalarm/presets/client-grit` |

> **Intentional preset difference (`recommended` / `standalone`):** In `recommended` and `standalone`, Biome includes `no-simple-trigger-user-identity` at severity `info` (informational only — exits `0` even under `biome check --error-on-warnings`), whereas ESTree (Oxlint / ESLint) intentionally omits it because ESTree only supports `warn` and `error` (which would fail `--deny-warnings` / `--max-warnings=0`). In `strict`, `standalone-strict` (`standaloneStrict`), and `client`, all 4 engines enable the exact same rule sets and severities.

> **Scope boundary with `@ciderjs/gasnuki` (`google.script.run` RPC boundaries):** `gasalarm/no-illegal-gas-run-args` performs fast, type-free syntactic checks on client-side `google.script.run` call sites (catching `new Date()`, functions/methods, `BigInt`, `Map`, `Set`, `RegExp`, and TypedArrays directly in arguments, even when `@ciderjs/gasnuki` is not installed). Type-aware RPC boundary validation — such as variables typed as `Date` / `Map` / `Set` / `RegExp` / `TypedArray` / `bigint`, circular object graphs, or server-side return values containing `Date` that silently become `null` on the client — is handled by [`@ciderjs/gasnuki`](https://github.com/luthpg/gasnuki).

> **Note (Biome 2.6+ JS default vs. GritQL fallback / Biome 2.0–2.5):** On Biome 2.6+, prefer `plugins` with `@ciderjs/gasalarm/presets/*` (**JavaScript plugins**, `dist/biome/js/*.js`) — they are faster and provide full lexical scope resolution, CST-accurate `type`-only import/export exclusion, `Protection` variable tracking, cross-sheet `getSheets()` scan recognition, same-file helper call-graph tracking, and strict `require-lock-release` statement-order checking matching Oxlint and ESLint. Every Biome diagnostic message is prefixed with `[gasalarm/<rule>]` so the rule ID is always visible even though Biome displays `plugin` as the category. If you use the GritQL fallback (`@ciderjs/gasalarm/presets/*-grit`, `*-grit`, `"extends": ["@ciderjs/gasalarm/configs/*"]`, `"@ciderjs/gasalarm/biome"`, or Biome 2.0–2.5 `.grit` files), GritQL has syntax-only limitations:
> - `no-unsupported-globals` cannot detect local shadowing (e.g., a function parameter named `fetch`) or aliased bare identifier references (e.g., `const E = TextEncoder`), and intentionally omits scope-sensitive globals (`location`, `history`) to avoid false positives on local variables.
> - `no-node-builtins` excludes inline type-only specifiers via text patterns and matches raw specifier text, so uncommon forms such as comments between `{` and `type` (e.g., `import { /* comment */ type Stats }`), aliasing a value export literally named `type` (e.g., `import { type as osType } from 'node:os'`), or escaped module specifiers (e.g., `require("\146s")`) are not resolved in GritQL mode.
> - `no-api-in-loop` only checks direct calls inside loops in GritQL mode (cross-sheet `getSheets()` message specialization and same-file helper indirect call tracking require Biome JS plugins or Oxlint/ESLint).
> - `no-simple-trigger-restricted-api` and `no-simple-trigger-user-identity` only inspect direct calls inside simple triggers (same-file helper call-graph tracking and `Protection` variable binding tracking require Biome JS plugins or Oxlint/ESLint).
> - `no-illegal-gas-run-args` does not check local shadowing of `google` / `Date` / `Map` / `Set` / `RegExp` / `BigInt` / TypedArrays or static bracket notation (`google.script.run['fn'](...)`) in GritQL mode (use Biome JS plugins or Oxlint/ESLint for full scope and bracket resolution).
> - `require-lock-release` in GritQL mode checks for `try ... finally { lock.releaseLock(); }` in the enclosing scope without enforcing strict statement adjacency between lock acquisition and `try` (unprotected statements between `waitLock()` and `try` as well as `LockService` local shadowing require Biome JS plugins or Oxlint/ESLint).

## Installation

```bash
pnpm add -D @ciderjs/gasalarm
```

## Usage

### Full-stack & Shared Modules (`src/server/**`, `src/shared/**`, `src/client/**`)

> **Important for shared utilities (`src/shared/**`):** If your server code imports shared modules (validators, formatters, constants, etc.), include **both `src/server/**` and `src/shared/**`** in the server preset scope (`recommended`, `strict`, `standalone`, or `standalone-strict`). Otherwise, browser-only APIs such as `URL`, `fetch`, or `structuredClone` inside `src/shared/**` will bypass server checks and throw `ReferenceError` at GAS V8 runtime. Keep `src/shared/**` strictly runtime-agnostic (plain ES / JSON utilities without browser or Node.js globals), and apply the `client` preset to `src/client/**`.

### Oxlint (`oxlint.config.ts`)

For server-only GAS projects:

```ts
import { recommendedRules } from '@ciderjs/gasalarm/oxlint';
import { defineConfig } from 'oxlint';

export default defineConfig({
  jsPlugins: ['@ciderjs/gasalarm'],
  rules: recommendedRules, // or strictRules / standaloneRules / standaloneStrictRules
});
```

For full-stack projects (`src/server/**` + `src/shared/**` for GAS V8, `src/client/**` for HtmlService frontend), scope via `overrides`:

```ts
import { clientRules, recommendedRules } from '@ciderjs/gasalarm/oxlint';
import { defineConfig } from 'oxlint';

export default defineConfig({
  overrides: [
    {
      files: ['src/server/**/*.{ts,js}', 'src/shared/**/*.{ts,js}'],
      jsPlugins: ['@ciderjs/gasalarm'],
      rules: recommendedRules, // or strictRules / standaloneRules / standaloneStrictRules
    },
    {
      files: ['src/client/**/*.{ts,js}'],
      jsPlugins: ['@ciderjs/gasalarm'],
      rules: clientRules,
    },
  ],
});
```

### Biome (`biome.json`)

#### Biome 2.6+ (Recommended)

Enable presets via `biome-manifest.json` (uses Biome JavaScript plugins by default) and scope directories with `includes`:

```json
{
  "plugins": [
    {
      "path": "@ciderjs/gasalarm/presets/recommended",
      "includes": ["src/server/**", "src/shared/**"]
    },
    {
      "path": "@ciderjs/gasalarm/presets/client",
      "includes": ["src/client/**"]
    }
  ]
}
```

For root-level standalone full-stack layouts (`server/`, `shared/`, `src/` — e.g. standalone web app templates), use `presets/standalone-strict` (which combines `strict` and `no-container-bound-api`):

```json
{
  "plugins": [
    {
      "path": "@ciderjs/gasalarm/presets/standalone-strict",
      "includes": ["server/**", "shared/**"]
    },
    {
      "path": "@ciderjs/gasalarm/presets/client",
      "includes": ["src/**"]
    }
  ]
}
```

To customize individual rule severities in Biome (for example, keeping `no-api-in-loop` as `warn` while using `strict` for other rules), list individual entries from `biome-manifest.json` (`@ciderjs/gasalarm/no-api-in-loop` vs `@ciderjs/gasalarm/no-api-in-loop-strict`, `@ciderjs/gasalarm/no-top-level-side-effects-strict`, `@ciderjs/gasalarm/require-lock-release-strict`, etc.).

**Local suppression in Biome:** Use `// biome-ignore lint/plugin/@ciderjs/gasalarm/<rule-name>: <reason>` on the line directly above a diagnostic to suppress a specific plugin rule without hiding other plugin rules (match the rule ID shown by `biome inspect plugins`, such as `@ciderjs/gasalarm/no-api-in-loop`, `@ciderjs/gasalarm/no-api-in-loop-strict`, or `@ciderjs/gasalarm/no-api-in-loop-grit`). You can also use `// biome-ignore lint/plugin: <reason>` to suppress all plugin diagnostics on the next line (built-in Biome lint rules remain enabled):

```ts
for (const sheet of ss.getSheets()) {
  // biome-ignore lint/plugin/@ciderjs/gasalarm/no-api-in-loop: intentional cross-sheet A1 marker scan
  const marker = sheet.getRange(1, 1).getValue();
}
```

If you need the GritQL fallback (`biome-manifest.json` `*-grit` entries or `configs/*`), use `@ciderjs/gasalarm/presets/{recommended,strict,standalone,standalone-strict,client}-grit`, individual `<rule>-grit` entries, or `"extends": ["@ciderjs/gasalarm/configs/{recommended,strict,standalone,standalone-strict,client}"]` (`"@ciderjs/gasalarm/biome"` for `recommended`).

#### Biome 2.0 – 2.5

Reference the generated `.grit` files directly in `plugins`:

```json
{
  "plugins": [
    "./node_modules/@ciderjs/gasalarm/dist/biome/rules/no-unsupported-globals.grit",
    "./node_modules/@ciderjs/gasalarm/dist/biome/rules/no-node-builtins.grit",
    "./node_modules/@ciderjs/gasalarm/dist/biome/rules/no-private-fields.grit",
    "./node_modules/@ciderjs/gasalarm/dist/biome/rules/no-static-class-fields.grit",
    "./node_modules/@ciderjs/gasalarm/dist/biome/rules/no-async-trigger.grit",
    "./node_modules/@ciderjs/gasalarm/dist/biome/rules/no-api-in-loop.grit",
    "./node_modules/@ciderjs/gasalarm/dist/biome/rules/no-unsupported-syntax.grit",
    "./node_modules/@ciderjs/gasalarm/dist/biome/rules/no-top-level-side-effects.grit",
    "./node_modules/@ciderjs/gasalarm/dist/biome/rules/no-simple-trigger-restricted-api.grit",
    "./node_modules/@ciderjs/gasalarm/dist/biome/rules/no-simple-trigger-user-identity.grit",
    "./node_modules/@ciderjs/gasalarm/dist/biome/rules/require-lock-release.grit"
  ]
}
```

For full-stack projects on Biome 2.0 – 2.5, place a nested `src/server/biome.json` (and `src/shared/biome.json` if shared utilities exist) with `"root": false` and `"extends": "//"` and list the `plugins` there (adjusting the relative path to `node_modules/`).

### ESLint (Flat Config)

```js
import gasalarm from '@ciderjs/gasalarm/eslint';
import tseslint from 'typescript-eslint';

export default [
  {
    files: ['src/server/**/*.{ts,js}', 'src/shared/**/*.{ts,js}'],
    languageOptions: { parser: tseslint.parser },
    plugins: { gasalarm },
    rules: gasalarm.configs.recommended.rules, // or strict / standalone / standaloneStrict
  },
  {
    files: ['src/client/**/*.{ts,js}'],
    languageOptions: { parser: tseslint.parser },
    plugins: { gasalarm },
    rules: gasalarm.configs.client.rules,
  },
  // Optional: when linting .cjs files containing legacy escapes or CommonJS syntax
  {
    files: ['src/server/**/*.cjs'],
    languageOptions: { sourceType: 'commonjs' },
    plugins: { gasalarm },
    rules: gasalarm.configs.recommended.rules,
  },
];
```

> **TypeScript 7.x note:** `@ciderjs/gasalarm`'s type definitions work with both TypeScript 6 and TypeScript 7 (`tsgo`), and Oxlint / Biome 2.6+ run natively on TS 7 projects. If your project uses `typescript@^7` with ESLint, note that `typescript-eslint` v8 currently requires TypeScript < 7 — prefer Oxlint or Biome 2.6+ on TS 7 projects, or co-install TypeScript 6 when running ESLint.

### Rule Options & Suggestions (Oxlint / ESLint)

In Oxlint and ESLint, `no-unsupported-globals` and `no-api-in-loop` accept options:

```ts
rules: {
  ...recommendedRules,
  // Exclude specific polyfilled globals
  'gasalarm/no-unsupported-globals': ['error', { allow: ['URL'] }],
  // Exclude specific methods and/or register custom loop-sensitive methods or bare helper functions
  'gasalarm/no-api-in-loop': [
    'warn',
    {
      allow: ['getValue'],
      additionalCalls: [
        'mySheetWriteHelper',
        {
          name: 'appendAuditRow',
          suggestion: 'Collect audit rows and flush once with setValues().',
        },
      ],
    },
  ],
}
```

> Built-in `LOOP_SENSITIVE_APIS` names (such as `getValue` and `appendRow`) only match member calls (`obj.getValue()`), whereas names registered in `additionalCalls` match both member calls (`repo.appendAuditRow()`) and bare helper calls (`appendAuditRow()`).

`gasalarm/no-unsupported-globals` also provides manual replacement suggestions (`suggest`, never applied automatically by `--fix`; review behavioral differences before applying interactively in editors or via `oxlint --fix-suggestions`). Suggestions are only emitted for simple single-argument / zero-argument calls where the replacement target global (`UrlFetchApp`, `Utilities`, `JSON`, `Date`) is not shadowed in scope:

- `fetch(url)` → `UrlFetchApp.fetch(url)` *(single-argument URL calls only; returns a synchronous `HTTPResponse` instead of `Promise<Response>`)*
- `btoa(str)` → `Utilities.base64Encode(str)` *(single-argument calls only)*
- `atob(str)` → `Utilities.newBlob(Utilities.base64Decode(str)).getDataAsString()` *(decodes as UTF-8 text rather than a Latin-1 binary string; for raw bytes use `Utilities.base64Decode()`)*
- `crypto.randomUUID()` → `Utilities.getUuid()`
- `structuredClone(value)` → `JSON.parse(JSON.stringify(value))` *(single-argument calls only; plain JSON-compatible values only — `Date`, `Map`/`Set`, and circular references are not preserved)*
- `performance.now()` → `Date.now()` *(epoch milliseconds rather than high-resolution monotonic elapsed time)*

## Compatibility & Support Matrix

| Runtime / Tool | Supported Versions | Tier & Notes |
| :--- | :--- | :--- |
| **Node.js** | `>=22.12.0` | Tested in CI on Node.js 22, 24, and 26 |
| **Oxlint** | `>=1.44.0` (`1.99.x` tested) | **Tier-1**: Full scope resolution, helper call-graph tracking, rule options (`allow` / `additionalCalls`), manual suggestions, and `oxlint.config.ts` (`jsPlugins` introduced in `1.19.0`, `oxlint.config.ts` in `1.43.0`, `suggestions` in `1.44.0`; `oxlint.config.ts` requires Node.js `>=22.18.0` or `>=24` — use `oxlint.config.mjs` or `.oxlintrc.json` on Node.js `22.12–22.17`) |
| **ESLint** | `>=9` Flat Config (`10.x` tested) | **Tier-1**: Full scope resolution, helper call-graph tracking, rule options, and manual suggestions (with `typescript-eslint` v8, use TypeScript 6) |
| **Biome `>=2.6`** | `biome-manifest.json` JS plugins (default) & `*-grit` fallback | **Tier-1 (JS default)**: Full scope resolution, `Protection` tracking, cross-sheet `getSheets()` guidance, helper tracking, and strict `require-lock-release` checks. Uses Biome's Developer Preview JS plugin API; if a Biome upgrade introduces an incompatibility, switch to `@ciderjs/gasalarm/presets/*-grit` |
| **Biome `2.0 – 2.5`** | Direct `.grit` paths (`dist/biome/rules/*.grit`) | **Tier-2 (GritQL)**: Syntax-only checks with documented GritQL limitations above |
| **TypeScript** | `6.x` & `7.x` (`tsgo`) | Type definitions verified with both `moduleResolution: "bundler"` and `"node16"` |

## Versioning & Public API Stability (v1 Contract)

Starting with `v1.0.0`, `@ciderjs/gasalarm` follows SemVer with the following explicit public API boundaries:

- **Covered by SemVer stability guarantees (breaking changes require a major release):**
  - Package `exports` subpaths (`.`, `./oxlint`, `./eslint`, `./spec`, `./biome`, `./biome/*`) and root compatibility fields (`main`, `module`, `types`).
  - `biome-manifest.json` (`version: 1`) preset IDs (`presets/{recommended,strict,standalone,standalone-strict,client}` and `*-grit`), individual rule IDs (`<rule>`, `<rule>-strict`, `*-grit`), and `configs/*` entries.
  - `./biome` (`dist/biome/preset.json`) and `./biome/*` (`dist/biome/rules/<rule>.grit`, `dist/biome/rules/strict/<rule>.grit`) paths and Biome 2.0+ GritQL compatibility.
  - All 13 rule IDs (`gasalarm/*`), 5 preset names and default severities (including the intentional Biome `info` vs. ESTree omission of `no-simple-trigger-user-identity` in `recommended` / `standalone`), ESTree rule option schemas (`allow`, `additionalCalls`), and ESTree suggestion `messageId`s.
  - `./spec` exported constant names, helper function signatures (`getCrossSheetLoopSuggestion`), and existing spec object property shapes (`UnsupportedGlobalSpec`, `LoopSensitiveApiSpec`, etc.).
- **Non-breaking changes (may ship in minor or patch releases):**
  - Adding new rules, presets, or entries to spec tables (`UNSUPPORTED_GLOBALS`, `NODE_BUILTINS`, `LOOP_SENSITIVE_APIS`, etc. — new diagnostics that may affect existing codebases are released in minor versions with release notes).
  - Refining diagnostic message wording (the `[gasalarm/<rule>] ` prefix in Biome outputs is preserved) and fixing false positives / false negatives.
  - Internal unexported chunk filenames under `dist/` (such as `dist/spec-*.mjs` or `dist/rolldown-runtime-*.mjs`).

## Changelog

See [CHANGELOG.md](https://github.com/luthpg/gasalarm/blob/main/CHANGELOG.md) for release history.

## License

[MIT](./LICENSE)
