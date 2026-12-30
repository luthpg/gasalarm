# @ciderjs/gasalarm

Linter plugins for **Google Apps Script (GAS) V8 runtime constraints** — built for **Oxlint**, **ESLint**, and **Biome**.

Catches Web/Node.js API hallucinations, GAS V8 syntax errors, and performance anti-patterns statically before `clasp push`.

## Rules

| Rule | `recommended` | `strict` | `standalone` | `client` | Description |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `gasalarm/no-unsupported-globals` | `error` | `error` | `error` | — | Disallows Web/DOM/Node.js globals unavailable in GAS V8 (`fetch`, `setTimeout`, `WebSocket`, `URL`, `TextEncoder`, `crypto`, `structuredClone`, `AbortController`, `AbortSignal`, `Headers`, `Request`, `Response`, `queueMicrotask`, `process`, `Buffer`, `document`, `localStorage`, `sessionStorage`, `indexedDB`, `HTMLElement`, `Worker`, `BroadcastChannel`, `MessageChannel`, etc.; `WebAssembly` and ES2024 methods such as `Object.groupBy` / `Map.groupBy` / `Promise.withResolvers` are available in GAS V8 and intentionally allowed, along with `typeof` guards, type annotations, and `import type`). **ESTree**: supports `{ allow?: string[] }` option and safe replacement suggestions |
| `gasalarm/no-node-builtins` | `error` | `error` | `error` | — | Disallows importing/re-exporting/requiring `node:*` or Node.js built-in modules (`fs`, `path`, `crypto`, etc.; `import type` / `export type` are allowed) |
| `gasalarm/no-private-fields` | `error` | `error` | `error` | — | Disallows `#private` class fields/methods (unsupported in GAS V8; also owns `static #field` without duplicating `no-static-class-fields`) |
| `gasalarm/no-static-class-fields` | `error` | `error` | `error` | — | Disallows `static field = ...` declarations (unsupported in GAS V8; `static #field` is handled by `no-private-fields` and `static accessor` by `no-unsupported-syntax` to avoid duplicate diagnostics) |
| `gasalarm/no-async-trigger` | `error` | `error` | `error` | — | Disallows `async` on GAS trigger/web-app entrypoints (`doGet`, `doPost`, `onOpen`, `onEdit`, `onInstall`, `onSelectionChange`, `onFormSubmit`), which expect synchronous return values. General exported `async` server functions called via `google.script.run` resolve normally to `withSuccessHandler` and are intentionally allowed |
| `gasalarm/no-api-in-loop` | `warn` | `error` | `warn` | — | Flags `getValue()` / `setValue()` / `appendRow()` etc. inside loops and array iteration callbacks. **ESTree**: supports `{ allow?: string[], additionalCalls?: Array<string \| { name: string; suggestion?: string }> }` |
| `gasalarm/no-unsupported-syntax` | `error` | `error` | `error` | — | Disallows syntax unsupported in GAS V8: top-level `await` / `for await...of`, dynamic `import()` (excluding Node built-ins handled by `no-node-builtins`), `import.meta`, class `static { ... }` blocks, `accessor` fields, `using` / `await using`, and RegExp `v` flag |
| `gasalarm/no-top-level-side-effects` | `warn` | `error` | `warn` | — | Flags top-level GAS service calls (`PropertiesService`, `SpreadsheetApp`, `CacheService`, etc.) executed outside functions on every trigger invocation |
| `gasalarm/no-simple-trigger-restricted-api` | `error` | `error` | `error` | — | Disallows APIs rejected or non-functional under `AuthMode.LIMITED` inside simple triggers (`onOpen`, `onEdit`, `onSelectionChange`), including same-file helper call-graph tracking (`openById`, `UrlFetchApp`, `DriveApp`, `GmailApp`, `MailApp`, `ScriptApp.getOAuthToken`, `Ui.showSidebar`, file sharing methods excluding `Protection.addEditor`, etc.) |
| `gasalarm/no-simple-trigger-user-identity` | Biome: `info` / ESTree: — | `warn` | Biome: `info` / ESTree: — | — | Flags `Session.getActiveUser()` / `Session.getEffectiveUser()` (with same-file helper tracking) and `<e>.user` inside simple triggers where external collaborators silently get empty strings (`""`). Biome emits `info` in `recommended`/`standalone` (exits `0` even with `--error-on-warnings`) and promotes to `warn` in `strict`; Oxlint/ESLint opt in via `strict` or explicit config |
| `gasalarm/no-container-bound-api` | — | — | `error` | — | Disallows container-bound GAS APIs (`getActiveSpreadsheet`, `getUi`, `getDocumentProperties`, etc.) for standalone GAS projects |
| `gasalarm/no-illegal-gas-run-args` | — | — | — | `error` | Disallows passing non-serializable values (`new Date()`, functions/methods, `BigInt` literals/`BigInt()`, `new Map()`, `new Set()`, `RegExp` literals/`RegExp()`, and TypedArrays such as `Uint8Array` / `BigInt64Array` — directly or nested in objects/arrays) to client-side `google.script.run` calls, which throw synchronous `TypeError`/`Error` in GAS HtmlService. Spread conversions such as `[...new Set(xs)]` / `[...new Uint8Array(buf)]` are allowed (except `BigInt64Array` / `BigUint64Array`) |

## Presets

All 4 presets are available across **Oxlint**, **ESLint**, **Biome JS (2.6+ default)**, and **Biome GritQL (`*-grit` fallback)**:

| Preset | Purpose | Oxlint / ESLint | Biome 2.6+ (JS default) | Biome 2.6+ (GritQL fallback) |
| :--- | :--- | :--- | :--- | :--- |
| `recommended` | Default GAS server preset (safe for existing projects) | `recommendedRules` / `configs.recommended` | `@ciderjs/gasalarm/presets/recommended` | `@ciderjs/gasalarm/presets/recommended-grit` |
| `strict` | Promotes `no-api-in-loop` & `no-top-level-side-effects` to `error`, and `no-simple-trigger-user-identity` to `warn` | `strictRules` / `configs.strict` | `@ciderjs/gasalarm/presets/strict` | `@ciderjs/gasalarm/presets/strict-grit` |
| `standalone` | `recommended` + `no-container-bound-api` (`error`) for standalone scripts | `standaloneRules` / `configs.standalone` | `@ciderjs/gasalarm/presets/standalone` | `@ciderjs/gasalarm/presets/standalone-grit` |
| `client` | Browser / HtmlService frontend (`no-illegal-gas-run-args`: `error`) | `clientRules` / `configs.client` | `@ciderjs/gasalarm/presets/client` | `@ciderjs/gasalarm/presets/client-grit` |

> **Scope boundary with `@ciderjs/gasnuki` (`google.script.run` RPC boundaries):** `gasalarm/no-illegal-gas-run-args` performs fast, type-free syntactic checks on client-side `google.script.run` call sites (catching `new Date()`, functions/methods, `BigInt`, `Map`, `Set`, `RegExp`, and TypedArrays directly in arguments, even when `@ciderjs/gasnuki` is not installed). Type-aware RPC boundary validation — such as variables typed as `Date` / `Map` / `Set` / `RegExp` / `TypedArray` / `bigint`, circular object graphs, or server-side return values containing `Date` that silently become `null` on the client — is handled by [`@ciderjs/gasnuki`](https://github.com/luthpg/gasnuki).

> **Note (Biome GritQL fallback / Biome 2.0–2.5):** On Biome 2.6+, `@ciderjs/gasalarm/presets/*` uses **JavaScript plugins** (`dist/biome/js/*.js`) with full lexical scope resolution, CST-accurate `type`-only import/export exclusion, `Protection` variable tracking, and same-file helper call-graph tracking — matching Oxlint and ESLint. If you use the GritQL fallback (`@ciderjs/gasalarm/presets/*-grit`, `*-grit`, or Biome 2.0–2.5 `.grit` files), GritQL has syntax-only limitations:
> - `no-unsupported-globals` cannot detect local shadowing (e.g., a function parameter named `fetch`) or aliased bare identifier references (e.g., `const E = TextEncoder`).
> - `no-node-builtins` excludes inline type-only specifiers via text patterns, so uncommon forms such as comments between `{` and `type` (e.g., `import { /* comment */ type Stats }`) or aliasing a value export literally named `type` (e.g., `import { type as osType } from 'node:os'`) are not distinguished from standard syntax.
> - `no-simple-trigger-restricted-api` and `no-simple-trigger-user-identity` only inspect direct calls inside simple triggers (same-file helper call-graph tracking and `Protection` variable binding tracking require Biome JS plugins or Oxlint/ESLint).
> - `no-illegal-gas-run-args` does not check local shadowing of `google` / `Date` / `Map` / `Set` / `RegExp` / `BigInt` / TypedArrays or static bracket notation (`google.script.run['fn'](...)`) in GritQL mode (use Biome JS plugins or Oxlint/ESLint for full scope and bracket resolution).

## Installation

```bash
pnpm add -D @ciderjs/gasalarm
```

## Usage

### Full-stack & Shared Modules (`src/server/**`, `src/shared/**`, `src/client/**`)

> **Important for shared utilities (`src/shared/**`):** If your server code imports shared modules (validators, formatters, constants, etc.), include **both `src/server/**` and `src/shared/**`** in the server preset scope (`recommended`, `strict`, or `standalone`). Otherwise, browser-only APIs such as `URL`, `fetch`, or `structuredClone` inside `src/shared/**` will bypass server checks and throw `ReferenceError` at GAS V8 runtime. Keep `src/shared/**` strictly runtime-agnostic (plain ES / JSON utilities without browser or Node.js globals), and apply the `client` preset to `src/client/**`.

### Oxlint (`oxlint.config.ts`)

For server-only GAS projects:

```ts
import { recommendedRules } from '@ciderjs/gasalarm/oxlint';
import { defineConfig } from 'oxlint';

export default defineConfig({
  jsPlugins: ['@ciderjs/gasalarm'],
  rules: recommendedRules, // or strictRules / standaloneRules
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
      rules: recommendedRules, // or strictRules / standaloneRules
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

Swap `recommended` for `strict` or `standalone` depending on your project. You can also enable individual rules (`"@ciderjs/gasalarm/no-unsupported-globals"`, etc.). If you prefer the GritQL implementation (for example, as a fallback from Biome JS plugins while in Developer Preview), use `@ciderjs/gasalarm/presets/{recommended,strict,standalone,client}-grit`, individual `<rule>-grit` entries, or `"extends": ["@ciderjs/gasalarm/configs/{recommended,strict,standalone,client}"]` (`"@ciderjs/gasalarm/biome"` for `recommended`).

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
    "./node_modules/@ciderjs/gasalarm/dist/biome/rules/no-simple-trigger-user-identity.grit"
  ]
}
```

For full-stack projects on Biome 2.0 – 2.5, place a nested `src/server/biome.json` (and `src/shared/biome.json` if shared utilities exist) with `"root": false` and `"extends": "//"` and list the `plugins` there (adjusting the relative path to `node_modules/`).

### ESLint (Flat Config)

```js
import gasalarm from '@ciderjs/gasalarm/eslint';

export default [
  {
    files: ['src/server/**/*.{ts,js}', 'src/shared/**/*.{ts,js}'],
    plugins: { gasalarm },
    rules: gasalarm.configs.recommended.rules, // or strict / standalone
  },
  {
    files: ['src/client/**/*.{ts,js}'],
    plugins: { gasalarm },
    rules: gasalarm.configs.client.rules,
  },
];
```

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

## License

[MIT](./LICENSE)
