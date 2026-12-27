# @graffhyrum/rule-validator

## 2.4.1

### Patch Changes

- 45d04e0: Skip `prefer-bun-file-io` in Node and Deno files, in tsconfig projects without Bun types, and in sync callbacks, exported sync APIs, and typed sync ports. Array callbacks and identifier arguments still report.
- f448e5a: Skip `prefer-bun-file-io` when `readFile` or `writeFile` options are not a proven literal.
- 7a8d686: Stop `type-predicate-name` from naming anonymous callback predicates after an enclosing variable.

## 2.4.0

### Minor Changes

- b33243a: Add the `rule-validator-migrate` command. It rewrites v1 CLI gates to the v2
  oxlint rule pack, preserves explicit file lists, installs the packaged edit
  hook, and backs up config and baseline files with rollback instructions.

## 2.3.0

### Minor Changes

- 268b6dc: Auto-fix `prefer-bun-file-io` diagnostics for already-awaited calls, calls inside `async` functions, and sync calls in non-async functions by converting the enclosing function to `async`, inserting `await`, and wrapping explicit return types in `Promise<T>`. Callbacks, `existsSync`, optional chains, `Promise.all` combinators, generators, constructors/accessors, type predicates, and top-level calls remain diagnostic-only.

## 2.2.2

### Patch Changes

- Narrow `prefer-bun-file-io` to an executable trigger table validated against the pinned Bun runtime. Guard incompatible read, write, and copy argument shapes, keep `existsSync` with `stat()`-based advice, and add `stat`/`statSync` triggers backed by full `Stats` parity probes.

## 2.2.1

### Patch Changes

- c5c9c40: Deepen `policy/plan-view.ts` accessors for gate outcomes and failures. Consolidate hook command execution through `runHookCommand`, and replace closure-based staged-selection wrappers with the `StagedSelectionResult` union.

## 2.2.0

### Minor Changes

- af21cac: Ship the rule pack as a JSON config, a JSONC config, and a config object for `oxlint.config.ts`. Consumers extend or import the form that matches their config file. No shipped form disables native oxlint categories.

### Patch Changes

- 7f18510: Update Typescript and minimatch

## 2.1.0

### Minor Changes

- d9d2ab9: The local oxlint rule pack now builds on typed AST and rule contracts derived from oxlint's plugin runtime.
- 565a91e: Port the oxlint rule pack to TypeScript so its rules are typechecked and covered by the quality gate.

### Patch Changes

- 7ffdcb1: Upgrade minimatch to 11.0.15.
- 16d8abc: Sort benchmark corpus rule IDs deterministically across locales.

## 2.0.0

### Major Changes

- d5f9ae5: Replace the hand-rolled scanner, baselines, doctor and CLI with a local oxlint rule pack. Consumers load `lint/.oxlintrc.json` through `bun lint` and use an edit hook for immediate feedback.

### Patch Changes

- 5f600a3: chore: update dependencies and remove oxlint tooling

## 1.4.1

### Patch Changes

- fd9c95c: Stop bundling dependencies into dist; package size drops from 19 MB.

## 1.4.0

### Minor Changes

- 11de6db: Implement the file-scoped quality gate contract for rule-validator, including path selection, baseline shrink-only updates, and shared JSON reports.

## 1.3.0

### Minor Changes

- ed2611e: Add `rule-validator doctor`: read-only self-diagnosis of the config, the rule registry, and the rule engine. `--fix` applies reversible repairs and records each run under `.doctor/`.

## 1.2.1

### Patch Changes

- 2137b4c: Packaging for release tarballs: `files` now ships the `src` bin targets and excludes test files, compiled release binaries, and local tool data; rule-validator declares its direct `minimatch` dependency.
- 9f88f5c: fix(deps): upgrade glob to ^14.0.4 to resolve GHSA-3g3m-2fjr-6pw4 and GHSA-g3hv-75wg-m249.

## 1.2.0

### Minor Changes

- a63dade: Flag ArkType schema strings that use the wrong keyword order or a bare instanceof, and flag type predicates whose names do not start with is or has.

## 1.1.3

### Patch Changes

- 3d9e18e: Reduce cyclomatic complexity in coverage-threshold parseLine to clear crap4ts CRAP threshold.

## 1.1.2

### Patch Changes

- a87a699: Add `crap4ts` as a dev dependency for CRAP-score analysis of complex, under-tested functions.

## 1.1.1

### Patch Changes

- f05c462: Add CI workflow running vet on pull requests and point agents at .audit for dep-update history.

## 1.1.0

### Minor Changes

- 3f7558e: Frame human CLI runs with a dim header and coloured verdict footer so output stands apart from surrounding shell noise. JSON, help, and version stay unframed.
- 2a3ac7f: Brand relative POSIX paths, centralize exclude lists, and make createAnalyzer parse-only with injectable deps for faster AST scans.

### Patch Changes

- 0e22fbe: Document agent toolkit and add Cursor hooks for cm, dcg, and ubs.
- 972a5f9: Enforce LF line endings and document Bun/shell-portable workflows.
- 69d65aa: Add stepdown-rule via local Bun runner and make package scripts Windows-safe.
- 0eeed08: Switched typecheck and declaration emit from the TypeScript native preview to the TypeScript 7 compiler. Updated the other dependencies to their latest versions.
- 89035cf: Fix coverage threshold script for Bun's stderr coverage output, bump dependencies to latest, and align type branding with TypeScript best practices.

## 1.0.0

### Minor Changes

- 275cf12: Add Elysia framework rule and scripts exclusion
  - Added `no-raw-response-in-elysia` rule to detect improper Response constructor usage in Elysia applications
  - Added `scripts/**` to default file exclusions to prevent scanning build/utility scripts

- f52442a: Add no-non-null-assertion rule to ban the ! operator

  New ESLint-style rule that disallows non-null assertions. Provides helpful
  message suggesting use of assertDefined() utility instead.

  Includes:
  - Rule implementation in src/rules/no-non-null-assertion.ts
  - Test coverage in src/rules/no-non-null-assertion.test.ts
  - assertDefined utility in src/assertions.ts for user reference

- 9325267: Add project tooling configuration: Biome linter/formatter, changesets for versioning, and git attributes for beads merge strategy.
- 4305b9d: Refactor rule validator into modular architecture with separate rule modules and TypeScript compiler integration. Each rule is now in its own file with tests.
- aceb7e7: Add production dependencies and build configuration: arktype for validation, commander for CLI, glob for file scanning. Add biome and changesets as dev dependencies.

### Patch Changes

- e01d5b9: Add type declaration generation config and build script for producing .d.ts files.
- 49c5e62: Remove duplicate printSummaryReport call in CLI — exitWithResult already prints the summary
- 3a7a1e7: Fix createVisitor double-visiting child nodes, fix glob exclude patterns not working with absolute paths, remove dead context field from VisitorOptions interface
- f426336: Improve type safety and testability
  - Add FileReader interface for dependency injection in scanFile()
  - Add bunFileReader default implementation
  - Add explicit type annotations throughout compiler.ts
  - Add is.nonNullExpression predicate for AST checking
  - Add comprehensive test coverage for compiler and CLI

- 570fffc: Update dependencies: @biomejs/biome 2.4.4, @types/node 25.3.2
- b761f71: Initialize beads issue tracking with rule-validator prefix.
- e8934ad: Add project documentation: AGENTS.md with agent instructions, README.md, and PRD documentation.
