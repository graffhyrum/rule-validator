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

Copy those entries into a consumer's `.cursor/hooks.json` and point the script
at the installed rule pack. Generated corpus files and files outside the
workspace are skipped.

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

The package no longer ships a CLI, baselines, a `doctor` command, or the two
JSON report formats. Consumers that called `rule-validator --files-from` must
switch to `bun lint --config <rule-pack>/lint/.oxlintrc.json <files>` and handle
their own baseline policy.
