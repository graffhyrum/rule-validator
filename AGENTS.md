# Agent Instructions

Navigation: dependency-update history and known breakages live in `.audit/` (see `.audit/latest-deps.tsv`).

This project uses **bd** (beads) for issue tracking. Run `bd onboard` to get started.

## Quick Reference

```shell
bd ready              # Find available work
bd show <id>          # View issue details
bd update <id> --status in_progress  # Claim work
bd close <id>         # Complete work
bd sync               # Sync with git
```

## Agent Toolkit

### bv — Bead Triage (read-only, use robot flags only)

```shell
bv --robot-triage --format toon | toon -d   # Full triage: priority, health, quick wins
bv --robot-next --format toon | toon -d     # Single top pick
bv --robot-insights --format toon | toon -d # Graph metrics + cycle detection
bv --robot-plan --format toon | toon -d     # Parallel execution tracks
```

Never run bare `bv` — it opens an interactive TUI that blocks the session.

### bd — Beads Issue Tracker

```shell
bd ready --json                             # Next unblocked issue
bd create "<title>" --type bug --priority p0 --label security --json
bd update <id> --status in_progress --json
bd close <id> --reason "Completed" --json
bd list --json
```

### toon — Token-Optimized Output

Pipe any `--robot-*` output through `toon -d` to decode token-efficient format back to JSON.
Add `--format toon` to bv commands; pipe to `toon -d` before passing to tools.
Pipes work the same in bash, zsh, and PowerShell when `bv`/`toon` are external CLIs.

### ms — Skill Discovery

```shell
ms suggest --machine --cwd .               # Load context-relevant skills before starting
ms search "<query>" -m                     # Find skills by intent
ms load "<skill-name>"                     # Load a skill
```

Always run `ms suggest` at session start before implementing anything novel.

### cass — Session Search

```shell
cass search "<query>" --json --limit 5     # Find prior solutions
cass status                                # Index health check
```

Search before implementing to surface prior work from past sessions.

### gh — GitHub CLI

```shell
gh issue list --state open --json number,title,labels
gh pr create --title "<title>" --body "<body>"
gh pr view <number> --json state,reviews,checks
```

### ubs — Security Scanner

```shell
ubs --format=json --diff .                 # Scan only changed files (fast, for pre-commit)
ubs --format=json .                        # Full scan
ubs --staged                               # Scan staged files only
```

Run `ubs --diff` before every commit. Convert critical/high findings to P0/P1 beads.

## TypeScript Coding Rules

### Context-carries-subject pattern

Before creating a zip/pair structure like `{ subject, ctx }`, check whether the
context type already holds a reference to the subject (e.g. `ctx.rule`). If it
does, the outer key is redundant — iterate over contexts and access the subject
via the context instead.

```typescript
// ❌ redundant: ctx.rule === rule
const pairs = rules.map((rule) => ({ rule, ctx: createCtx(rule) }));
for (const { rule, ctx } of pairs) {
	rule.visit(ctx, node);
}

// ✅ context already carries the reference
const contexts = rules.map((rule) => createCtx(rule));
for (const ctx of contexts) {
	ctx.rule.visit(ctx, node);
}
```

Read all imported type files before designing loop structures involving context objects.

### Code quality gate

`bun run vet` and `bun fastvet` run the same 9-step gate, in order:

1. `bun fmt --no-script --check`
2. `bun audit`
3. `bun check`
4. `bun lint --type-aware --no-script`
5. `AGENT=1 bun test --coverage` plus the coverage threshold
6. `stepdown-rule` (check mode, not fix)
7. `bun lint --no-script --config lint/.oxlintrc.json` (this package, against itself)
8. `crap4ts`
9. `deslop-please-ts`

`bun run vet --quiet` and `bun run vet --help` are the supported flags. Run the gate before closing any bead or declaring done. `bun test` alone does not catch type, lint, or coverage failures.

Mutation testing is not part of the gate. Run it ad-hoc with `bun run mutate4ts`, which targets `src/support/config/assertions.ts`, `src/support/paths/exclude-patterns.ts`, and `src/support/paths/paths.ts`.

## Bun Test Isolation Rules

Bun shares a single module cache across all test files in a run. `mock.module()` patches
that shared cache, so a mock left open after one file completes will bleed into every
subsequent file that imports the same path.

### Rule 1 — always restore after mock.module

Every test file that calls `mock.module()` must restore the cache in `afterAll`:

```typescript
import { mock, afterAll } from "bun:test";

mock.module("./some-dependency.ts", () => ({ getValue: () => 42 }));

afterAll(() => mock.restore());
```

Omitting `afterAll(() => mock.restore())` causes cross-file contamination whose
symptom is a test that passes in isolation but fails (or vice-versa) when the full
suite runs.

### Rule 2 — use the `?fresh` pattern to access the real module from a mocked path

Inside a file that has already called `mock.module("./foo.ts", ...)`, a normal
`import` of `./foo.ts` returns the mock. To obtain the real (unmocked) module in the
same file, append the `?fresh` query suffix to bust the cache:

```typescript
// The mock is in effect for the bare path:
mock.module("./compiler.ts", () => ({ compile: mockCompile }));

// Retrieve the real module via cache-busting import (type cast required because
// Bun does not expose ?fresh in its TypeScript types):
const real = await (import as (s: string) => Promise<unknown>)(
  "./compiler.ts?fresh"
);
```

The `as (s: string) => Promise<unknown>` cast is required because the TypeScript
compiler rejects string expressions with query suffixes through the normal
`import()` call signature. Cast the result to the expected module type before use.

### Rule 3 — assert before restore

Spy assertions must come **before** `mock.restore()`. Restore clears call history:

```typescript
// ✅ assert first, then restore
expect(spy).toHaveBeenCalledWith(expectedArg);
mock.restore();

// ❌ spy history is empty after restore — assertion is a no-op
mock.restore();
expect(spy).toHaveBeenCalledWith(expectedArg);
```

Never place spy assertions in `finally` blocks that also call `mock.restore()`.

## Toolkit

| Tool | Purpose                      | Key constraint                                                                           |
| ---- | ---------------------------- | ---------------------------------------------------------------------------------------- |
| br   | Issue tracker + triage       | `br doctor` at session start; `git push` at session end                                  |
| cm   | Procedural memory (rules)    | `cm context "<task>"`; Cursor `sessionStart` hook (`.cursor/hooks/cm-session-start.ps1`) |
| bv   | Graph-aware triage           | Always use `--robot-*` flags (bare `bv` blocks agents)                                   |
| ms   | Skill discovery              | `ms suggest --machine --cwd .` at session start                                          |
| cass | Session search (episodic)    | `cass search "<q>" --json --limit 5`                                                     |
| toon | Token codec (40-60% savings) | Pipe: `--format toon \| toon -d`                                                         |
| ubs  | Security scanner             | `.ubsignore`; `ubs --diff` before commits; `afterFileEdit` hook                          |
| dcg  | Destructive command guard    | Cursor `beforeShellExecution` (`.cursor/hooks/dcg-guard.ps1`, `failClosed: true`)        |

All tools support `--help`.

### Git hooks

`bun install` runs `git-hooks/setup-hooks.ts`, which points `core.hooksPath` at `.githooks/` when `.git` is present and exits 0 when it is not. The hook files are Bun entry points:

- `.githooks/pre-commit` runs `quality-gate/use-cases/validate-staged.ts`. A partially staged path (`git status --porcelain=v1` with both columns dirty) fails before any check. Otherwise the script asks `@graffhyrum/file-selector` for the staged paths (`--staged --format json`) and, when the selection is non-empty, checks `bun fmt --check`, `bun lint --type-aware --config lint/.oxlintrc.json`, and `stepdown-rule analyze --files-from` on those paths. An empty selection exits 0. An empty `--files-from` is never passed, because that would scan the whole tree. Every run appends `{ timestamp, hook, durationMs, fileCount, exitCode, failedStep }` to gitignored `.vet-metrics.jsonl`.
- `.githooks/pre-push` and `.githooks/pre-merge-commit` run `bun run vet` on every branch and append `{ timestamp, hook, durationMs, exitCode }` to `.vet-metrics.jsonl`.

`.cursor/hooks.json` runs `bun run vet --quiet` on the agent stop hook. There is no pull-request CI workflow. `publish.yml` publishes on `v*` tags.
