# Rule admission corpus

This directory holds the deterministic corpus used to check that the rule pack
still catches the anti-patterns it claims to catch.

`generate-corpus.ts` writes 300 TypeScript files, a sorted `files.txt`, and a
`manifest.json` of expected rule ids per file. It derives the manifest by
running the rule pack, then deduplicates findings by file and rule.

```bash
bun benchmark/generate-corpus.ts
bun benchmark/check.ts
```

`check.ts` exits 1 when the rule pack finds a rule that the manifest does not
expect, or misses one that it does. Generated files live under `corpus/` and are
gitignored. The manifest and generator are the source of truth, so rerun the
generator after changing a rule.
