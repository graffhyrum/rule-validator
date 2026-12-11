<div align="center">

```
██████╗ ██╗   ██╗██╗   ██╗███████╗██╗██████╗ ███████╗███████╗████████╗███████╗
██╔══██╗██║   ██║██║   ██║██╔════╝██║██╔══██╗██╔════╝██╔════╝╚══██╔══╝██╔════╝
██████╔╝██║   ██║██║   ██║█████╗  ██║██████╔╝█████╗  █████╗     ██║   ███████╗
██╔══██╗██║   ██║██║   ██║██╔══╝  ██║██╔══██╗██╔══╝  ██╔══╝     ██║   ╚════██║
██║  ██║╚██████╔╝╚██████╔╝███████╗██║██║  ██║███████╗███████╗   ██║   ███████║
╚═╝  ╚═╝ ╚═════╝  ╚═════╝ ╚══════╝╚═╝╚═╝  ╚═╝╚══════╝╚══════╝   ╚═╝   ╚══════╝  VALIDATOR
```

[![Bun 1.4.5](https://img.shields.io/badge/Bun-1.4.5-f9f1e1?logo=bun)](https://bun.sh)
[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)

**Scan TypeScript and JavaScript files against lint rules, then fail the run on errors.**

[Quick example](#scan-one-file) · [Flags](#common-flags) · [Configuration](#configuration) · [Library entry](#call-it-from-typescript) · [FAQ](#faq)

</div>

## TL;DR

**The problem.** You have project-specific prohibitions — patterns that should never appear in source — that a general-purpose linter does not know about, and you want them to fail a gate with stable, baseline-able output.

**The solution.** `@graffhyrum/rule-validator` scans TS/JS files with both regex rules (`RULES` in [src/rules.ts](src/rules.ts)) and AST rules (`AST_RULES` in [src/rules/all-rules.ts](src/rules/all-rules.ts)), deduplicates the results ([src/scan-dedup.ts](src/scan-dedup.ts)), and assigns an exit code from the outcome.

**Why use rule-validator?**

| Feature               | What you get                                                                             |
| --------------------- | ---------------------------------------------------------------------------------------- |
| Regex + AST rules     | Two rule engines, deduplicated into one result set                                       |
| Scoped and full scans | A pattern glob, or `--files` / `--files-from -` for staged paths                         |
| Two JSON outputs      | `--json` for the legacy scan format, `--report json` for the structured report           |
| Baselines             | `--baseline`, `--update-baseline`, and `--seed` to gate on new violations only           |
| Doctor command        | A separate `doctor` command for environment diagnostics, with file-scoped flags rejected |
| Library entry         | `scanFiles`, `scanFile`, and `RULES` exported from `src/index.ts`                        |

## Quick example

You need [Bun](https://bun.sh) 1.4.5. From this directory, after `bun install` at the repository root:

```bash
bun run src/cli.ts --help
bun run src/cli.ts src/exclude-patterns.ts
```

`--help` exits 0. The file scan exits 0 and prints a pass line for 1 file. The rule count in that line is `RULES.length` — the AST rules still run even though the count names only the regex rules.

```bash
bun run validate                                   # full project scan
bun run src/cli.ts --files src/cli.ts              # scoped run
bun run src/cli.ts --report json                   # structured report
bun run src/cli.ts --json                          # legacy scan JSON
bun run src/cli.ts --version                       # version from package.json
```

With no baseline, warnings still exit 0 and errors exit 1 (`outcomeExitCode` in [src/run-frame.ts](src/run-frame.ts)). A usage error exits 2.

## Scan one file

The pattern argument is a glob. `bun run validate` runs `bun run src/cli.ts` with no pattern, which scans `**/*.{ts,tsx,js,jsx}` using the excludes in [src/exclude-patterns.ts](src/exclude-patterns.ts). For a single file, pass its path:

```bash
bun run src/cli.ts src/exclude-patterns.ts
```

A clean file prints a pass line and exits 0. A file with errors exits 1.

## Design philosophy

1. **Two engines, one result.** Regex rules are cheap and textual; AST rules understand syntax. `scan-dedup` merges both so the same finding is not reported twice.
2. **Errors fail, warnings don't.** By default an error exits 1 and a warning exits 0, so adding advisory rules does not break a gate.
3. **Staged-path friendly.** `--files`, `--files-from -`, and `--renames-from` let the same CLI run on a whole project or on exactly the staged files.
4. **Versioned baselines.** Seed and update a violation baseline so a gate can fail on new violations rather than on legacy debt.
5. **Doctor is separate.** Environment diagnostics live in their own command so file-scoped flags cannot leak into it.

## Comparison with alternatives

| Tool                 | Rule model                                      | Trade-off vs rule-validator                                                                                        |
| -------------------- | ----------------------------------------------- | ------------------------------------------------------------------------------------------------------------------ |
| ESLint / oxlint      | Large plugin ecosystems, configured per project | Broad style and correctness coverage; rule-validator is a small, purpose-built rule set with baseline-aware output |
| `tsc`                | Type errors                                     | Complementary — type-correct code can still violate a project prohibition                                          |
| `grep` / text search | Raw pattern matching                            | No AST awareness and no deduplication; rule-validator adds both plus exit codes and baselines                      |
| `rule-validator`     | Regex + AST rules, deduplicated, baseline-able  | Narrow by design; it is a gate input, not a general linter                                                         |

## Installation

From the `ts-quality` repository root:

```bash
bun install
cd packages/rule-validator
```

The `bin` is `./src/cli.ts`. The package is published to npm as `@graffhyrum/rule-validator`; its license is MIT, and the text is [LICENSE](LICENSE). GitHub release tarballs remain available as an install option.

## Quick start

1. `bun run src/cli.ts --help` to see every flag.
2. `bun run src/cli.ts src/exclude-patterns.ts` to scan one file.
3. `bun run validate` to scan the whole project with the default glob.
4. Add `--report json` or `--json` when a gate needs machine-readable output.
5. Seed a baseline with `--seed`, then use `--baseline` (the default path) so only new violations fail.
6. Use `rule-validator doctor` when the environment itself is suspect; file-scoped flags are rejected there.

## Common flags

The pattern argument is a glob. These flags are on `rule-validator --help`:

| Flag                    | Effect                                                          |
| ----------------------- | --------------------------------------------------------------- |
| `--json`                | Print the legacy scan JSON                                      |
| `--report json`         | Print the structured report                                     |
| `--files <path>`        | Repeated path for a scoped run                                  |
| `--files-from <path>`   | Newline-separated paths, or `-` for stdin                       |
| `--renames-from <path>` | `from<TAB>to` rename map for baseline carry                     |
| `--baseline <path>`     | Path to the violation baseline file                             |
| `--update-baseline`     | Shrink stored baseline counts after a clean run                 |
| `--seed`                | Create a baseline from the current violation counts (full scan) |
| `-V, --version`         | Print the version from `package.json`                           |
| `-h, --help`            | Show the flags                                                  |

`rule-validator doctor` is a separate command defined in [src/doctor/cli.ts](src/doctor/cli.ts). File-scoped flags are rejected with that command.

```text
pattern | --files | --files-from ──► regex scan (RULES)  ─┐
                                                          ├─► scan-dedup ──► report ──► exit code
                                    AST scan (AST_RULES) ─┘                    │
                                                                              └─► baseline compare
```

## Configuration

The loader looks for `rule-validator.config.json` from the working directory up to the filesystem root (`findConfigFile` in [src/config.ts](src/config.ts)). A missing file changes nothing. The schema allows `exclude` and `rules`; a rule entry allows `exclude`. Any other key is rejected. Invalid JSON throws, and the CLI's top-level catch exits 1.

```json
{
	"exclude": ["legacy/**"],
	"rules": {
		"no-non-null-assertion": { "exclude": ["src/generated/**"] }
	}
}
```

## Call it from TypeScript

[src/index.ts](src/index.ts) exports `scanFiles`, `scanFile`, and `RULES`. The package `main` is `./dist/index.js`, written by `bun run build`; types come from `bun run build:declaration`. The `exports` map exposes `.` and `./cli`.

```ts
import { scanFile, scanFiles, RULES } from "@graffhyrum/rule-validator";
```

## Exit codes

| Code | Meaning                                                                           |
| ---- | --------------------------------------------------------------------------------- |
| 0    | No errors (warnings are allowed), or `--help` / `--version`                       |
| 1    | Errors found, invalid config JSON, or an internal failure caught at the top level |
| 2    | Usage error                                                                       |

With no baseline, warnings exit 0 and errors exit 1 (`outcomeExitCode`).

## Develop

`bun run vet` is `bun run fastvet`. That script runs `build`, `typecheck`, `fix`, `custom-hooks`, and `test:coverage`. `fix` runs oxlint with `--fix` and oxfmt. Contributor notes are in [AGENTS.md](AGENTS.md).

## Troubleshooting

| Symptom                                          | Fix                                                                                                                      |
| ------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------ |
| Pass line rule count does not match the findings | The count is `RULES.length`; AST rules still run but are not counted in that line.                                       |
| A file is unexpectedly scanned or skipped        | Check the pattern and the excludes in `src/exclude-patterns.ts`, plus `exclude` in `rule-validator.config.json`.         |
| Exit 1 on warnings only                          | Warnings should exit 0; check for an error-level finding or an invalid config JSON, which the top-level catch maps to 1. |
| Config key rejected                              | The schema allows only `exclude` and `rules`, with `exclude` inside a rule. Remove unknown keys.                         |
| Baseline run fails unexpectedly                  | Use `--update-baseline` after a clean run, or `--seed` to rebuild the baseline from a full scan.                         |
| Doctor rejects `--files`                         | That is intentional: file-scoped flags are not valid with `doctor`.                                                      |

## Limitations

- Published to the public npm registry as `@graffhyrum/rule-validator`.
- Rules are project-specific; this is not a general-purpose linter with a plugin ecosystem.
- The pass-line count refers to regex rules only, even though AST rules run.
- A missing config file is fine, but invalid JSON fails the CLI with exit 1.
- `dist/` must be built before importing the package by name; in this checkout, import from `src/index.ts`.

## FAQ

**What is the difference between `--json` and `--report json`?** `--json` is the legacy scan format; `--report json` is the structured report.

**Do warnings fail the gate?** No. With no baseline, warnings exit 0 and errors exit 1.

**How do I scan only staged files?** Use `--files-from -` with a path list (for example from `file-selector`) plus `--renames-from` for baseline carry.

**Where does the config file live?** `rule-validator.config.json`, searched from the working directory up to the filesystem root. Missing is a no-op.

**What does `doctor` do?** It is a separate diagnostics command defined in [src/doctor/cli.ts](src/doctor/cli.ts); file-scoped flags are rejected with it.

**Why is the rule count smaller than I expected?** It is `RULES.length` — the regex rules. AST rules are additional and still execute.

## About Contributions

Issues and pull requests are welcome.

## License

[MIT](LICENSE)
