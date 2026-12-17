# @graffhyrum/rule-validator

A local oxlint rule pack that blocks project-specific anti-patterns during
editing, at commit, and in the quality gate.

## Use it in a project

Add the config to a repository that uses Bun or oxlint.

```bash
bun add -d @graffhyrum/rule-validator oxlint
```

Point `bun lint` at the packaged config.

```bash
bun lint --no-script --type-aware --config node_modules/@graffhyrum/rule-validator/lint/.oxlintrc.json
```

The config disables native rule categories, then enables `typescript/no-non-null-assertion`
and eleven `rv/*` rules. Every finding is an error. The rules inspect syntax and
bindings, so they do not call the type checker.

## Migrate from v1

Run the migration from the root of a repository that still uses the old gate.

```bash
bunx @graffhyrum/rule-validator migrate --dry-run
bunx @graffhyrum/rule-validator migrate
```

`--dry-run` prints every change and writes nothing. The default run backs up
each original under `.rule-validator-migrate/backup/`, writes a new gate
command, installs the edit hooks, and prints the exact `cp` and `rm` commands
that undo it. A second run is a no-op. `--format json` emits the same plan and
result as machine-readable output. Running the local script works too:
`bun run migrate [options] [root]`.

The migration passes explicit `--files` paths to `bun lint`, including test
files that ordinary discovery would miss. A `--files-from` list becomes a small
`scripts/rule-validator-gate.ts` wrapper so the list still drives the gate.
`rule-validator.config.json` and baseline files move into the backup rather
than being converted silently. Usages that have no v2 equivalent, such as
`--report json`, `doctor`, and baselines used for debt, are listed under
`Flags` for a human to resolve.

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
Consumers handle their own baseline policy after migrating.
