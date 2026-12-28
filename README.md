# @ciderjs/gasalarm

Linter plugins for **Google Apps Script (GAS) V8 runtime constraints** — built for **Oxlint**, **ESLint**, and **Biome**.

Catches Web/Node.js API hallucinations, GAS V8 syntax errors, and performance anti-patterns statically before `clasp push`.

## Rules

| Rule | Default | Description |
| :--- | :--- | :--- |
| `gasalarm/no-unsupported-globals` | `error` | Disallows Web/Node.js globals unavailable in GAS V8 (`fetch`, `setTimeout`, `WebSocket`, `URL`, `TextEncoder`, `crypto`, `process`, `Buffer`, etc.; `typeof` guards are allowed) |
| `gasalarm/no-node-builtins` | `error` | Disallows importing/re-exporting/requiring `node:*` or Node.js built-in modules (`fs`, `path`, `crypto`, etc.; `import type` / `export type` are allowed) |
| `gasalarm/no-private-fields` | `error` | Disallows `#private` class fields/methods (unsupported in GAS V8) |
| `gasalarm/no-static-class-fields` | `error` | Disallows `static field = ...` declarations (unsupported in GAS V8) |
| `gasalarm/no-async-trigger` | `error` | Disallows `async` on GAS entrypoints (`doGet`, `doPost`, `onOpen`, `onEdit`, etc.) |
| `gasalarm/no-api-in-loop` | `warn` | Warns on `getValue()` / `setValue()` / `appendRow()` etc. inside loops and array iteration callbacks |

> **Note (Biome GritQL fallback / Biome 2.0–2.5):** On Biome 2.6+, `@ciderjs/gasalarm/presets/recommended` uses **JavaScript plugins** (`dist/biome/js/*.js`) with full lexical scope resolution and CST-accurate `type`-only import/export exclusion — matching Oxlint and ESLint. If you use the GritQL fallback (`@ciderjs/gasalarm/presets/recommended-grit`, `*-grit`, or Biome 2.0–2.5 `.grit` files), GritQL has two known syntax-only limitations:
> - `no-unsupported-globals` cannot detect local shadowing (e.g., a function parameter named `fetch`) or aliased bare identifier references (e.g., `const E = TextEncoder`).
> - `no-node-builtins` excludes inline type-only specifiers via text patterns, so uncommon forms such as comments between `{` and `type` (e.g., `import { /* comment */ type Stats }`) or aliasing a value export literally named `type` (e.g., `import { type as osType } from 'node:os'`) are not distinguished from standard syntax.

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
    "./node_modules/@ciderjs/gasalarm/dist/biome/rules/no-api-in-loop.grit"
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
