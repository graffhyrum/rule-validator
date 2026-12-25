---
"@graffhyrum/rule-validator": patch
---

Skip `prefer-bun-file-io` in Node and Deno files, in tsconfig projects without Bun types, and in sync callbacks, exported sync APIs, and typed sync ports. Array callbacks and identifier arguments still report.
