# @graffhyrum/rule-validator

A local oxlint rule pack that blocks project-specific anti-patterns during
editing, at commit, and in the quality gate.

## Use it in a project

Add the rule pack to a repository that uses Bun or oxlint.

```bash
bun add -d @graffhyrum/rule-validator oxlint
```

Your own config extends the pack instead of pointing `bun lint` at it with
`--config`. Pick the form that matches the config file your project already
uses.

`.oxlintrc.json`

```json
{
	"extends": ["./node_modules/@graffhyrum/rule-validator/lint/.oxlintrc.json"]
}
```

`.oxlintrc.jsonc`

```jsonc
{
	// The pack ships a commented JSONC form too.
	"extends": ["./node_modules/@graffhyrum/rule-validator/lint/jsonc/.oxlintrc.jsonc"],
}
```

`oxlint.config.ts`

```ts
import { defineConfig } from "oxlint";
import { ruleValidatorConfig } from "@graffhyrum/rule-validator/lint/config.mjs";

export default defineConfig({ extends: [ruleValidatorConfig] });
```

The JSONC and TypeScript pack targets ship in the config-forms work (PR #26)
and are not on the main branch yet. The JSON target is available now.

If you already have a config, add the `extends` entry or the import to it
instead of replacing the file. Keep your own rules and native categories as
they are. Rules you set locally override the pack, which does not disable any
oxlint category. Run `bun lint` or `oxlint` the way you already do; your config
loads the pack automatically.

The pack enables `typescript/no-non-null-assertion` and eleven `rv/*` rules.
Every finding is an error. The `rv/*` rules inspect syntax and bindings, so
they do not call the type checker.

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

The migration detects one consumer config at the root — `.oxlintrc.json`,
`.oxlintrc.jsonc`, or `oxlint.config.ts` — and adds the matching pack to its
`extends`. It creates a `.oxlintrc.json` when none exists, and flags the
situation without guessing when more than one config is present. It adds the
`ruleValidatorConfig` import and extends entry for a TypeScript config.

The new gate command uses `bun lint --no-script --deny-warnings` with explicit
`--files` paths, including test files that ordinary discovery would miss. A
`--files-from` list becomes a small `scripts/rule-validator-gate.ts` wrapper so
the list still drives the gate; neither command passes `--config`, because your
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
