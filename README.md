# @graffhyrum/rule-validator

A local oxlint rule pack that blocks project-specific anti-patterns during
editing, at commit, and in the quality gate.

## Use it in a project

Add the rule pack to a repository that uses Bun.

```bash
bun add -d @graffhyrum/rule-validator oxlint
```

Then extend the pack from your own oxlint config. Pick the form that matches
the config file you already use.

`.oxlintrc.json`

```json
{
	"extends": ["./node_modules/@graffhyrum/rule-validator/lint/.oxlintrc.json"]
}
```

`.oxlintrc.jsonc`

```jsonc
{
	// The pack ships a commented JSONC config too.
	"extends": ["./node_modules/@graffhyrum/rule-validator/lint/jsonc/.oxlintrc.jsonc"],
}
```

`oxlint.config.ts`

```ts
import { defineConfig } from "oxlint";
import { ruleValidatorConfig } from "@graffhyrum/rule-validator/lint/config.mjs";

export default defineConfig({ extends: [ruleValidatorConfig] });
```

If you already have a config, add the `extends` entry or the import to it
instead of replacing the file. Keep your own rules and native categories as
they are. Rules you set in your own config override the pack, which does not
disable any oxlint category.

Run `bun lint --no-script` directly, or set your `lint` script to
`bun lint --no-script`. Bun is required to load the pack's TypeScript plugin.

The pack enables `typescript/no-non-null-assertion` and eleven `rv/*` rules.
Every finding is an error. The `rv/*` rules inspect syntax and bindings, so they
do not call the type checker.

## Migrate from v1

Run the migration from the root of a repository that still uses the old gate.

```bash
bunx @graffhyrum/rule-validator migrate --dry-run
bunx @graffhyrum/rule-validator migrate
```

`--dry-run` prints every change and writes nothing. The default run backs up
each original under `.rule-validator-migrate/backup/`, writes a new gate
command, extends your oxlint config with the rule pack, installs the edit
hooks, and prints the exact `cp` and `rm` commands that undo it. A second run
is a no-op. `--format json` emits the same plan and result as machine-readable
output. Running the local script works too: `bun run migrate [options] [root]`.

The migration detects one consumer config at the root (`.oxlintrc.json`,
`.oxlintrc.jsonc`, or `oxlint.config.ts`) and adds the matching pack to its
`extends`. It creates a `.oxlintrc.json` when none exists, and flags the
situation without guessing when more than one config is present. It adds the
`ruleValidatorConfig` import and extends entry for a TypeScript config.

The new gate command uses `bun lint --no-script --deny-warnings` with explicit
`--files` paths, including test files that ordinary discovery would miss. A
`--files-from` list becomes a small `scripts/rule-validator-gate.ts` wrapper so
the list still drives the gate. Neither command passes `--config`, because your
config supplies the pack. `rule-validator.config.json` and baseline files move
into the backup rather than being converted silently. Usages that have no v2
equivalent, such as `--report json`, `doctor`, and baselines used for debt, are
listed under `Flags` for a human to resolve.

## Rules

| Rule                        | Blocks                                                                         |
| --------------------------- | ------------------------------------------------------------------------------ |
| `no-waitForTimeout`         | Static Playwright waits                                                        |
| `template-literals-only`    | String concatenation with a string literal                                     |
| `no-static-classes`         | Classes with only static members                                               |
| `no-expect-typeof-tobe`     | Runtime `typeof` assertions                                                    |
| `no-toBeInstanceOf`         | Constructor assertions, except `ArkErrors`                                     |
| `no-unknown-as-cast`        | `as unknown as T` double casts                                                 |
| `no-raw-response-in-elysia` | Raw `Response` in files importing Elysia, except `proc.*` reads                |
| `no-raw-locator-in-spec`    | `page.locator()` in files containing `test.describe()`                         |
| `arktype-schema-strings`    | Bare `instanceof` and format keywords after a constraint                       |
| `no-non-null-assertion`     | Postfix `!`                                                                    |
| `prefer-bun-file-io`        | Replaceable `node:fs` calls with no Bun-incompatible flags                     |
| `type-predicate-name`       | Guards not named `is*` or `has*`, assertions not named with those or `assert*` |

## `prefer-bun-file-io` trigger table

`lint/helpers/fs-triggers.ts` owns the single trigger table used by the rule, its
diagnostics, its auto-fixes, and the tests below. A call fires only when a
differential probe against the pinned Bun runtime measured a behavior-preserving
replacement for its argument shape. All Bun replacements are asynchronous, so
sync `node:fs` callers must `await` them.

The rule skips a file whose shebang names `node` or `deno`, and a file whose
nearest `tsconfig.json` sets `compilerOptions.types` without `bun`. It also
skips a call inside a sync function that cannot become `async` without changing
a caller contract: a callback argument other than an array method such as
`map` or `forEach`, a function invoked from such a callback, an exported
function, or a method on a typed port or `implements` class.

| Symbol          | Bun replacement                                                                         | Static guard (skip when)                                                                                 |
| --------------- | --------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------- |
| `readFile`      | `Bun.file(path).text()` for UTF-8, else `Bun.file(path).bytes()`                        | encoding other than `utf8`/`utf-8`, a `flag` option, or an options argument that is not a proven literal |
| `readFileSync`  | `Bun.file(path).text()` for UTF-8, else `Bun.file(path).bytes()`                        | encoding other than `utf8`/`utf-8`, a `flag` option, or an options argument that is not a proven literal |
| `writeFile`     | `Bun.write(path, data, { createPath: false })`                                          | `flag` other than `w`, `mode`, non-UTF-8 `encoding`, or an options argument that is not a proven literal |
| `writeFileSync` | `Bun.write(path, data, { createPath: false })`                                          | `flag` other than `w`, `mode`, non-UTF-8 `encoding`, or an options argument that is not a proven literal |
| `existsSync`    | `Bun.file(path).stat()` with `ENOENT -> false` (`Bun.file(path).exists()` is file-only) | none                                                                                                     |
| `unlink`        | `Bun.file(path).delete()`                                                               | none                                                                                                     |
| `unlinkSync`    | `Bun.file(path).delete()`                                                               | none                                                                                                     |
| `copyFile`      | `Bun.write(dest, Bun.file(src))`                                                        | more than 2 arguments (copy flags)                                                                       |
| `copyFileSync`  | `Bun.write(dest, Bun.file(src))`                                                        | more than 2 arguments (copy flags)                                                                       |
| `stat`          | `Bun.file(path).stat()`                                                                 | none                                                                                                     |
| `statSync`      | `Bun.file(path).stat()`                                                                 | none                                                                                                     |

`{ createPath: false }` keeps Node's `ENOENT` when the parent directory is
missing; `Bun.write` creates parent directories by default. `Bun.write`'s
`mode` option applies when the input is a `BunFile`, not a string, which is why
`mode` options on `writeFile` are skipped. `Bun.file(path).exists()` returns
`false` for directories and symlinks to directories, so `existsSync` advice
uses `stat()` with an `ENOENT` guard.

Bun's own docs say to use `node:fs` for directories (`Bun's implementation of
node:fs is fast`), so directory APIs are not triggers. Probes against
`Bun.Glob`, `lstatSync`, `rm`, and `realpathSync` found behavior differences:
`Bun.Glob` omits dotfiles by default, `Bun.file().stat()` follows symlinks,
`Bun.file().delete()` reports `EISDIR` where `rm` reports `ERR_FS_EISDIR`, and
`stat()` cannot substitute for `realpath()`.

### Auto-fixes

`bun lint --fix` rewrites calls that have a single-expression Bun replacement
and whose arguments carry no callback, spread, or unrecognized option key:

- Already-awaited calls (`await readFile(path, "utf8")`) become the Bun
  expression in place.
- Calls inside an `async` function gain an `await` (parenthesized when the
  result is immediately accessed, e.g. `(await Bun.file(path).stat()).size`).
- Calls in a non-async enclosing function convert that function to `async`,
  insert `await` on the Bun replacement, and wrap an explicit return type in
  `Promise<T>` (e.g. `function load(): string` becomes
  `async function load(): Promise<string>`). Multiple fixed calls in one
  function insert `async ` and wrap the return type once.

No fix is emitted for `existsSync` (its `ENOENT -> false` guard needs
surrounding code), callback-style `node:fs` calls, `Promise.all` combinators
(inserting `await` would serialize them), optional chains, top-level calls with
no enclosing function, generators, class constructors/getters/setters, functions
with type-predicate return types, or callback functions passed to another call
(converting them would change what their caller receives). Existing
`Promise<T>`/`PromiseLike<T>` return annotations are left unchanged. Existing
`node:fs` imports are left in place when their last call is fixed.

## Edit hook

This repo checks every file an agent writes. `.cursor/hooks.json` runs
`.cursor/hooks/rules-after-edit.ts` on `postToolUse` for `Write` and on
`afterFileEdit`. The script lints only the written file and returns findings as
`additional_context` so the agent can fix them in the same turn.

```json
{
	"hooks": {
		"postToolUse": [{ "command": "bun .cursor/hooks/rules-after-edit.ts", "matcher": "Write" }],
		"afterFileEdit": [{ "command": "bun .cursor/hooks/rules-after-edit.ts" }]
	}
}
```

The migration writes these entries into a consumer's `.cursor/hooks.json`
instead. The shipped `lint/rules-after-edit.ts` resolves its config from its
own location in `node_modules`, so it works from any consumer root. Generated
corpus files and files outside the workspace are skipped.

## Exceptions

Use a local disable comment only when the anti-pattern is required by the test
or fixture itself. Include the reason on the same line.

```ts
// oxlint-disable-next-line rv/no-expect-typeof-tobe -- fixture for the rule under test
expect(typeof value).toBe("string");
```

Do not add file-wide exclusions for tests. Scan test files with the same rules
as source files.

## Develop

```bash
bun install
bun run validate
bun test
bun run vet
```

`lint/plugin.test.ts` pins one passing and one failing case for every custom
rule. `benchmark/generate-corpus.ts` writes a deterministic dirty corpus, and
`bun benchmark/check.ts` checks the rule pack against the corpus manifest.

The package no longer ships the old gate CLI, baselines, a `doctor` command, or
the two JSON report formats. `rule-validator-migrate` is the only CLI it ships.
Consumers that called `rule-validator --files-from` must extend the pack from
their own oxlint config as shown above, run `bun lint --no-script <files>`, and
handle their own baseline policy.
