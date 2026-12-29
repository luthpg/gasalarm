# @ciderjs/gasalarm

Linter plugins for **Google Apps Script (GAS) V8 runtime constraints** — built for **Oxlint**, **ESLint**, and **Biome**.

Catches Web/Node.js API hallucinations, GAS V8 syntax errors, and performance anti-patterns statically before `clasp push`.

## Rules

| Rule | Default (`recommended`) | Description |
| :--- | :--- | :--- |
| `gasalarm/no-unsupported-globals` | `error` | Disallows Web/DOM/Node.js globals unavailable in GAS V8 (`fetch`, `setTimeout`, `WebSocket`, `URL`, `TextEncoder`, `crypto`, `process`, `Buffer`, `document`, `localStorage`, `sessionStorage`, `indexedDB`, `HTMLElement`, `Worker`, `BroadcastChannel`, `MessageChannel`, etc.; `typeof` guards are allowed) |
| `gasalarm/no-node-builtins` | `error` | Disallows importing/re-exporting/requiring `node:*` or Node.js built-in modules (`fs`, `path`, `crypto`, etc.; `import type` / `export type` are allowed) |
| `gasalarm/no-private-fields` | `error` | Disallows `#private` class fields/methods (unsupported in GAS V8; also owns `static #field` without duplicating `no-static-class-fields`) |
| `gasalarm/no-static-class-fields` | `error` | Disallows `static field = ...` declarations (unsupported in GAS V8; `static #field` is handled by `no-private-fields` and `static accessor` by `no-unsupported-syntax` to avoid duplicate diagnostics) |
| `gasalarm/no-async-trigger` | `error` | Disallows `async` on GAS entrypoints (`doGet`, `doPost`, `onOpen`, `onEdit`, `onInstall`, `onSelectionChange`, `onFormSubmit`) |
| `gasalarm/no-api-in-loop` | `warn` | Warns on `getValue()` / `setValue()` / `appendRow()` etc. inside loops and array iteration callbacks |
| `gasalarm/no-unsupported-syntax` | `error` | Disallows syntax unsupported in GAS V8: top-level `await` / `for await...of`, dynamic `import()` (excluding Node built-ins handled by `no-node-builtins`), `import.meta`, class `static { ... }` blocks, `accessor` fields, `using` / `await using`, and RegExp `v` flag |
| `gasalarm/no-top-level-side-effects` | `warn` | Warns on top-level GAS service calls (`PropertiesService`, `SpreadsheetApp`, `CacheService`, etc.) executed outside functions on every trigger invocation |
| `gasalarm/no-simple-trigger-restricted-api` | `error` | Disallows APIs rejected or non-functional under `AuthMode.LIMITED` inside simple triggers (`onOpen`, `onEdit`, `onSelectionChange`), including same-file helper call-graph tracking (`openById`, `UrlFetchApp`, `DriveApp`, `GmailApp`, `MailApp`, `ScriptApp.getOAuthToken`, `Ui.showSidebar`, file sharing methods excluding `Protection.addEditor`, etc.) |
| `gasalarm/no-simple-trigger-user-identity` | Biome: `info` / ESTree: opt-in (`off`) | Flags `Session.getActiveUser()` / `Session.getEffectiveUser()` (with same-file helper tracking) and `<e>.user` inside simple triggers where external collaborators silently get empty strings (`""`). Biome emits `info` (exits `0` even with `--error-on-warnings`); Oxlint/ESLint users can opt in with `'warn'` / `'error'` |
| `gasalarm/no-container-bound-api` | opt-in (`off`) | Disallows container-bound GAS APIs (`getActiveSpreadsheet`, `getUi`, `getDocumentProperties`, etc.) for standalone GAS projects |
| `gasalarm/no-illegal-gas-run-args` | opt-in (`off`) | Disallows passing `new Date()` or functions/methods (directly or nested in objects/arrays) as arguments to client-side `google.script.run` calls, which throw a synchronous `TypeError` in GAS HtmlService |

> **Scope boundary with `@ciderjs/gasnuki` (`google.script.run` RPC boundaries):** `gasalarm/no-illegal-gas-run-args` performs fast, type-free syntactic checks on client-side `google.script.run` call sites (catching `new Date()` and function/method literals directly in arguments, even when `@ciderjs/gasnuki` is not installed). Type-aware RPC boundary validation — such as variables typed as `Date`, circular object graphs, or server-side return values containing `Date` that silently become `null` on the client — is handled by [`@ciderjs/gasnuki`](https://github.com/luthpg/gasnuki).

> **Note (Biome GritQL fallback / Biome 2.0–2.5):** On Biome 2.6+, `@ciderjs/gasalarm/presets/recommended` uses **JavaScript plugins** (`dist/biome/js/*.js`) with full lexical scope resolution, CST-accurate `type`-only import/export exclusion, `Protection` variable tracking, and same-file helper call-graph tracking — matching Oxlint and ESLint. If you use the GritQL fallback (`@ciderjs/gasalarm/presets/recommended-grit`, `*-grit`, or Biome 2.0–2.5 `.grit` files), GritQL has syntax-only limitations:
> - `no-unsupported-globals` cannot detect local shadowing (e.g., a function parameter named `fetch`) or aliased bare identifier references (e.g., `const E = TextEncoder`).
> - `no-node-builtins` excludes inline type-only specifiers via text patterns, so uncommon forms such as comments between `{` and `type` (e.g., `import { /* comment */ type Stats }`) or aliasing a value export literally named `type` (e.g., `import { type as osType } from 'node:os'`) are not distinguished from standard syntax.
> - `no-simple-trigger-restricted-api` and `no-simple-trigger-user-identity` only inspect direct calls inside simple triggers (same-file helper call-graph tracking and `Protection` variable binding tracking require Biome JS plugins or Oxlint/ESLint).
> - `no-illegal-gas-run-args` does not check local shadowing of `google` / `Date` or static bracket notation (`google.script.run['fn'](...)`) in GritQL mode (use Biome JS plugins or Oxlint/ESLint for full scope and bracket resolution).

## Installation

```bash
pnpm add -D @ciderjs/gasalarm
```

## Usage

### Oxlint (`oxlint.config.ts`)

```ts
import { defineConfig } from 'oxlint';

export default defineConfig({
  jsPlugins: ['@ciderjs/gasalarm'],
  rules: {
    'gasalarm/no-unsupported-globals': 'error',
    'gasalarm/no-node-builtins': 'error',
    'gasalarm/no-private-fields': 'error',
    'gasalarm/no-static-class-fields': 'error',
    'gasalarm/no-async-trigger': 'error',
    'gasalarm/no-api-in-loop': 'warn',
    'gasalarm/no-unsupported-syntax': 'error',
    'gasalarm/no-top-level-side-effects': 'warn',
    'gasalarm/no-simple-trigger-restricted-api': 'error',
  },
});
```

For full-stack projects (e.g., browser frontend in `src/client/` + GAS V8 in `src/server/`), scope via `overrides`:

```ts
import { defineConfig } from 'oxlint';

export default defineConfig({
  overrides: [
    {
      files: ['src/server/**/*.{ts,js}'],
      jsPlugins: ['@ciderjs/gasalarm'],
      rules: {
        'gasalarm/no-unsupported-globals': 'error',
        'gasalarm/no-node-builtins': 'error',
        'gasalarm/no-private-fields': 'error',
        'gasalarm/no-static-class-fields': 'error',
        'gasalarm/no-async-trigger': 'error',
        'gasalarm/no-api-in-loop': 'warn',
        'gasalarm/no-unsupported-syntax': 'error',
        'gasalarm/no-top-level-side-effects': 'warn',
        'gasalarm/no-simple-trigger-restricted-api': 'error',
      },
    },
  ],
});
```

### Biome (`biome.json`)

#### Biome 2.6+ (Recommended)

Enable the recommended preset via `biome-manifest.json` (uses Biome JavaScript plugins by default), optionally scoped to GAS server directories with `includes`:

```json
{
  "plugins": [
    {
      "path": "@ciderjs/gasalarm/presets/recommended",
      "includes": ["src/server/**"]
    }
  ]
}
```

Or enable individual rules (`"@ciderjs/gasalarm/no-unsupported-globals"`, etc.). If you prefer the GritQL implementation (for example, as a fallback from Biome JS plugins while in Developer Preview), use `@ciderjs/gasalarm/presets/recommended-grit`, individual `<rule>-grit` entries, or `"extends": ["@ciderjs/gasalarm/biome"]`.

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

For full-stack projects on Biome 2.0 – 2.5, place a nested `src/server/biome.json` with `"root": false` and `"extends": "//"` and list the `plugins` there (adjusting the relative path to `node_modules/`).

### ESLint (Flat Config)

```js
import gasalarm from '@ciderjs/gasalarm/eslint';

export default [
  {
    files: ['src/server/**/*.{ts,js}'],
    plugins: { gasalarm },
    rules: gasalarm.configs.recommended.rules,
  },
];
```

## License

MIT
