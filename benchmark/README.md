# Rule-engine bake-off

This directory compares the hand-rolled rules in `@graffhyrum/rule-validator`
against the same prohibitions implemented as an [oxlint JS plugin](https://oxc.rs/docs/guide/usage/linter/writing-js-plugins.html).

The comparison is deliberately scoped to **rule detection**, not the whole gate.
Baselines, the two JSON output contracts, `doctor`, and config discovery have no
oxlint equivalent; both sides are given the same explicit file list so those
features cannot skew timing.

## Layout

- `generate-corpus.ts` — deterministic dirty corpus generator (the e2e fixture source of truth).
- `corpus/` — generated files, `files.txt`, and `manifest.json` (expected findings).
- `../lint/plugin.mjs` + `../lint/.oxlintrc.json` — the equivalent rules under oxlint.
- `compare.ts` — runs both tools, normalizes findings to `file:line:rule`, checks parity.
- `run-*.sh` — one shell entrypoint per tool so timing measures the same invocation shape.
- `measure.sh` — hyperfine timing, peak RSS via `/usr/bin/time -v`, LoC, and parity report.
- `report.ts` — renders the measured numbers as a compact Markdown table.
- `results/` — generated reports (gitignored).

## Run

```bash
bun benchmark/generate-corpus.ts   # build the dirty corpus
bun benchmark/compare.ts           # equivalence gate; exits 1 unless aligned
bash benchmark/measure.sh          # timing + memory + LoC + parity
```

The measure script accepts `WARMUP` and `RUNS` environment variables, e.g.
`RUNS=30 bash benchmark/measure.sh`.

## Commands under test

| Side                      | Command                                                                                |
| ------------------------- | -------------------------------------------------------------------------------------- |
| baseline                  | `bun run src/cli/cli.ts --json --files-from benchmark/corpus/files.txt`                |
| oxlint direct             | `bunx oxlint -c lint/.oxlintrc.json --format json <files>`                             |
| oxlint direct, type-aware | same plus `--type-aware` (measures the flag's fixed cost)                              |
| oxlint via Bun            | `bun lint --no-script --type-aware --config lint/.oxlintrc.json --format json <files>` |

All commands run from the repo root. `bun lint` must be pointed at the oxlint
config explicitly with `--config`; from `lint/` it auto-discovers the
config, but paths outside that directory are linted with default rules instead.

The oxlint config disables every native rule category, so only the `rv/*` rules
run. Bun's built-in linter uses oxlint 1.87-era rules while `bunx oxlint` here is
1.98; both are measured separately for that reason.

## Comparison rules

Baseline emits each regex/AST duplicate at a different column for the same
`file:line:rule`; findings are deduplicated at that key before comparison.
The manifest only records which rules are expected in which file, so the
manifest check is presence-level while the baseline-vs-oxlint check is
line-level. Findings are matched by rule id, not message text. Severity is
checked only on the oxlint side: every finding must be `error`, because the
enforcing config turns the two advisory rules into blocking rules.

Caveats worth keeping in view when reading the numbers:

- oxlint JS plugin rules cannot consult the type checker. None of these rules
  need type information — they need AST shape and binding resolution, which
  the plugin API provides. Enabling `--type-aware` is for parity with the
  project's gate, not because these rules require it.
- `bunx oxlint` adds launcher overhead versus `bun lint`; treat the direct
  oxlint numbers as the engine cost and the Bun numbers as the realistic
  entrypoint cost.
- LoC compares rule implementations only: baseline `src/rules/**` +
  `src/support/rules/rules.ts` versus `lint/plugin.mjs` + its config. The
  harness itself is reported separately and is not part of either approach.
