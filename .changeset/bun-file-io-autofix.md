---
"@graffhyrum/rule-validator": minor
---

Auto-fix `prefer-bun-file-io` diagnostics for already-awaited calls, calls inside `async` functions, and sync calls in non-async functions by converting the enclosing function to `async`, inserting `await`, and wrapping explicit return types in `Promise<T>`. Callbacks, `existsSync`, optional chains, `Promise.all` combinators, generators, constructors/accessors, type predicates, and top-level calls remain diagnostic-only.
