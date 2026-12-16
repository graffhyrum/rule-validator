---
"@graffhyrum/rule-validator": major
---

Replace the hand-rolled scanner, baselines, doctor and CLI with a local oxlint rule pack. Consumers load `lint/.oxlintrc.json` through `bun lint` and use an edit hook for immediate feedback.
