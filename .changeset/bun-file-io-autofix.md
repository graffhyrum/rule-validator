---
"@graffhyrum/rule-validator": minor
---

Auto-fix `prefer-bun-file-io` diagnostics for already-awaited calls and calls inside `async` functions. Callbacks, `existsSync`, optional chains, `Promise.all` combinators, and non-async callers remain diagnostic-only.
