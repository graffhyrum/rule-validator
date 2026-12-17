/** A consumer repo with representative v1 gate usage. */

import { mkdtemp, rm } from "node:fs/promises";
import { resolve } from "node:path";
import { CONFIG_PATH, WRAPPER_PATH } from "../plan/constants.ts";

export const EXPECTED_COMMAND = `bun lint --no-script --config ${CONFIG_PATH} --deny-warnings`;
export const EXPECTED_VALIDATE = `${EXPECTED_COMMAND} src/a.ts src/a.test.ts`;
export const EXPECTED_WRAPPER_COMMAND = `bun ${WRAPPER_PATH} .gate-files.txt`;

export const FIXTURE_FILES: Readonly<Record<string, string>> = {
	"package.json": `{
\t"name": "consumer",
\t"scripts": {
\t\t"validate": "rule-validator --files src/a.ts src/a.test.ts",
\t\t"check": "bun run rule-validator --files-from .gate-files.txt",
\t\t"rules": "bun run validate",
\t\t"report": "rule-validator --report json --files src/a.ts"
\t}
}
`,
	".gate-files.txt": "src/a.ts\nsrc/a.test.ts\n",
	"src/a.ts": "export const a = 1;\n",
	"src/a.test.ts": "export const tested = true;\n",
	"scripts/validate.ts":
		'const GATE = "rule-validator --files scripts/vet.ts scripts/vet.test.ts";\nexport default GATE;\n',
	".githooks/pre-commit": "bunx rule-validator --files-from .gate-files.txt\n",
	".cursor/hooks.json": `{
\t"version": 1,
\t"hooks": {
\t\t"postToolUse": [
\t\t\t{ "command": "bun .cursor/hooks/rules-after-edit.ts", "matcher": "Write" }
\t\t],
\t\t"stop": [
\t\t\t{ "command": "bun run vet --quiet" }
\t\t]
\t}
}
`,
	"bunfig.toml": "[test]\n# rule-validator --files src/a.ts src/a.test.ts\n",
	".github/workflows/ci.yml": `name: CI
jobs:
  gate:
    runs-on: ubuntu-latest
    steps:
      - run: bunx rule-validator --files src/a.ts src/a.test.ts
`,
	"run.sh": "#!/bin/sh\nrule-validator --files src/a.ts\n",
	"AGENTS.md": "# Consumer\n\nRun rule-validator --files src/a.ts src/a.test.ts for the gate.\n",
	"rule-validator.config.json": '{\n\t"exclude": ["generated/**"]\n}\n',
	".quality/rule-validator-baseline.json": '{\n\t"version": 1,\n\t"files": {}\n}\n',
};

export async function createFixture(): Promise<string> {
	const root = await mkdtemp("/tmp/opencode/rv-migrate-");
	for (const [path, content] of Object.entries(FIXTURE_FILES)) {
		await Bun.write(resolve(root, path), content);
	}
	return root;
}

export async function destroyFixture(root: string): Promise<void> {
	await rm(root, { recursive: true, force: true });
}
