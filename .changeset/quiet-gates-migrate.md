---
"@graffhyrum/rule-validator": minor
---

Add the `rule-validator-migrate` command. It rewrites v1 CLI gates to the v2
oxlint rule pack, preserves explicit file lists, installs the packaged edit
hook, and backs up config and baseline files with rollback instructions.
