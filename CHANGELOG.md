# Changelog

All notable changes to `@ciderjs/gasalarm` will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [1.0.0] - 2027-01-01

### Added

- **v1.0.0 SemVer contract freeze**: Stabilized all 13 rules, 5 presets (`recommended`, `strict`, `standalone`, `standalone-strict`, `client`), package exports (`.`, `./oxlint`, `./eslint`, `./spec`, `./biome`, `./biome/*`), and `biome-manifest.json` v1.
- **ESTree vs Biome preset contract tests**: Locked the intentional `no-simple-trigger-user-identity` severity contract (`info` in Biome `recommended`/`standalone` vs omitted in ESTree `recommended`/`standalone`; `warn` in `strict`/`standalone-strict` across all engines).
- **Biome 2.6+ per-rule suppression guide & regression tests** (#24, #25): Documented `// biome-ignore lint/plugin/@ciderjs/gasalarm/<rule-name>: <reason>` (including `-strict` and `-grit` suffixes) and added Biome 2.6 CLI regression tests.
- **Compatibility & support matrix** (#23): Documented supported Node.js (`>= 22.12.0`, with `>= 22.18.0` / `>= 24` note for `oxlint.config.ts`), Oxlint (`>= 1.44.0`, tested on `1.99.x`), ESLint (`>= 9`), Biome (`>= 2.6` JS plugins / `2.0–2.5` GritQL), and TypeScript 6 / 7 matrix.
- **Release safety & CI hardening** (#23): Aligned CI Node.js matrix to 22 / 24 / 26, defaulted `publish.yml` `workflow_dispatch` to `dry_run: true`, and added npm tarball completeness verification.
- **`CHANGELOG.md`**: Added release history from `v0.1.0` through `v1.0.0` (kept in repository and excluded from the published npm tarball).

## [0.4.0] - 2026-12-31

### Added

- **`gasalarm/require-lock-release`** (#13, #20): Added the 13th rule to verify that locks acquired via `LockService.getScriptLock()` / `getUserLock()` / `getDocumentLock()` are released inside `try ... finally` (`warn` in `recommended`/`standalone`, `error` in `strict`/`standalone-strict`).
- **`standalone-strict` preset** (#20): Added the 5th preset combining `strict` severities with `no-container-bound-api` (`standaloneStrictRules`, `configs.standaloneStrict`, `@ciderjs/gasalarm/presets/standalone-strict`).
- **Expanded `gasalarm/no-unsupported-globals`** (#14, #20): Added `location` and `history` (total 46 globals) in Oxlint, ESLint, and Biome JS (with local shadowing awareness; omitted in GritQL fallback to prevent false positives).
- **Expanded `gasalarm/no-api-in-loop`** (#20, #21): Expanded from 11 to 42 Range/Sheet APIs with 1:1 batch replacements, added cross-sheet `getSheets()` loop recognition, and added same-file top-level helper tracking (up to depth 3) in Oxlint, ESLint, and Biome JS.

## [0.3.2] - 2026-12-30

### Changed

- Added `[gasalarm/<rule>] ` diagnostic prefix to all Biome JS and GritQL rules (#17, #18).
- Clarified `no-api-in-loop` guidance to distinguish single-sheet batch APIs from cross-sheet patterns (#18).
- Reduced Biome JS plugin bundle size by ~56% via `/* @__PURE__ */` annotations (#18).

### Fixed

- Fixed Biome GritQL `no-api-in-loop` loop detection (`for...of`/`for...in`, `for await`, braceless loops, computed property names, direct array iteration callbacks) (#17).
- Fixed duplicate reporting on object shorthand properties (e.g. `{ fetch }`) in ESTree `no-unsupported-globals` (#17).

## [0.3.1] - 2026-12-30

### Added

- Expanded `gasalarm/no-illegal-gas-run-args` across all 4 engines to detect `BigInt`, `Map`, `Set`, `RegExp`, and 12 TypedArrays (`new` / `.from()` / `.of()`), while allowing spread conversions such as `[...new Set(xs)]` and `[...new Uint8Array(buf)]` (#15, #16).
- Added `GAS_RUN_ILLEGAL_CONSTRUCTOR_SPECS` as a single source of truth in `@ciderjs/gasalarm/spec` (#15).
- Added GAS V8 empirical regression tests ensuring `WebAssembly`, ES2024 methods (`Object.groupBy`, `Map.groupBy`, `Promise.withResolvers`), and general `google.script.run` `async` functions are not falsely reported (#15).

## [0.3.0] - 2026-12-29

### Added

- Added Biome 2.6+ JavaScript plugins alongside GritQL fallbacks (`*-grit`) with zero runtime dependencies (#5, #6, #7, #9, #10, #12).
- Added 6 new rules (total 12): `no-unsupported-syntax`, `no-top-level-side-effects`, `no-simple-trigger-restricted-api`, `no-simple-trigger-user-identity`, `no-container-bound-api`, and `no-illegal-gas-run-args`.
- Expanded `no-unsupported-globals` to 44 Web / DOM / Node.js globals.
- Added 4 presets (`recommended`, `strict`, `standalone`, `client`) across Oxlint, ESLint, and Biome.
- Added ESTree rule options (`allow`, `additionalCalls`) and 6 manual replacement suggestions (`suggest`) for `no-unsupported-globals`.
- Bundled MIT `LICENSE` file in the npm package.

## [0.2.0] - 2026-12-26

### Added

- Added 17 Web API globals to `no-unsupported-globals` and allowed `typeof` existence guards (#3).
- Added `UnsupportedGlobalSpec.usage` to `@ciderjs/gasalarm/spec` (#3).
- Added 3-linter parity tests across Oxlint, ESLint, and Biome (#3).

### Fixed

- Excluded `import type` / `export type` and bare `sqlite` / `test` from `no-node-builtins`, while fixing `export ... from` and dynamic `import()` detection (#3).
- Fixed Biome `no-api-in-loop` array iteration method coverage and `no-async-trigger` function expression detection (#3).

## [0.1.0] - 2026-12-25

### Added

- Initial release with 6 core GAS V8 lint rules (`no-unsupported-globals`, `no-node-builtins`, `no-private-fields`, `no-static-class-fields`, `no-async-trigger`, `no-api-in-loop`) for Oxlint, ESLint (Flat Config), and Biome (GritQL).

[1.0.0]: https://github.com/luthpg/gasalarm/compare/v0.4.0...v1.0.0
[0.4.0]: https://github.com/luthpg/gasalarm/compare/v0.3.2...v0.4.0
[0.3.2]: https://github.com/luthpg/gasalarm/compare/v0.3.1...v0.3.2
[0.3.1]: https://github.com/luthpg/gasalarm/compare/v0.3.0...v0.3.1
[0.3.0]: https://github.com/luthpg/gasalarm/compare/v0.2.0...v0.3.0
[0.2.0]: https://github.com/luthpg/gasalarm/compare/v0.1.0...v0.2.0
[0.1.0]: https://github.com/luthpg/gasalarm/releases/tag/v0.1.0
