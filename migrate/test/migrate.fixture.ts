import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import {
	PACK_JSON,
	PACK_JSONC,
	PACK_TS_SPECIFIER,
	RULE_VALIDATOR_CONFIG,
	V2_COMMAND,
	WRAPPER_PATH,
} from "../plan/constants.ts";

export const EXPECTED_COMMAND = V2_COMMAND;
export const EXPECTED_VALIDATE = `${EXPECTED_COMMAND} 'src/a.ts' 'src/a.test.ts'`;
export const EXPECTED_WRAPPER_COMMAND = `bun ${WRAPPER_PATH} '.gate-files.txt'`;

export const JSON_CONFIG = `{
	"rules": {
		"typescript/no-non-null-assertion": "off"
	}
}
`;
export const JSONC_CONFIG = `{
	// Keep this comment.
	"rules": {
		"no-debugger": "warn",
	},
}
`;
export const TS_CONFIG = `import { defineConfig } from "oxlint";

export default defineConfig({
	rules: {
		"no-debugger": "warn",
	},
});
`;

export const JSON_EXTENDS = `"extends": ["${PACK_JSON}"]`;
export const JSONC_EXTENDS = `"extends": ["${PACK_JSONC}"]`;
export const TS_IMPORT = `import { ${RULE_VALIDATOR_CONFIG} } from "${PACK_TS_SPECIFIER}";`;
export const TS_EXTENDS = `extends: [${RULE_VALIDATOR_CONFIG}]`;

const CONFIG_FILES: Readonly<Record<string, string>> = {
	".oxlintrc.json": JSON_CONFIG,
	".oxlintrc.jsonc": JSONC_CONFIG,
	"oxlint.config.ts": TS_CONFIG,
};

export const FIXTURE_FILES: Readonly<Record<string, string>> = {
	"package.json": `{
	"name": "consumer",
	"scripts": {
		"validate": "rule-validator --files src/a.ts src/a.test.ts",
		"check": "bun run rule-validator --files-from .gate-files.txt",
		"rules": "bun run validate",
		"report": "rule-validator --report json --files src/a.ts"
	}
}
`,
	".gate-files.txt": "src/a.ts\nsrc/a.test.ts\n",
	"src/a.ts": "export const a = 1;\n",
	"src/a.test.ts": "export const tested = true;\n",
	"scripts/validate.ts":
		'const GATE = "rule-validator --files scripts/vet.ts scripts/vet.test.ts";\nexport default GATE;\n',
	".githooks/pre-commit": "bunx rule-validator --files-from .gate-files.txt\n",
	".cursor/hooks.json": `{
	"version": 1,
	"hooks": {
		"postToolUse": [
			{ "command": "bun .cursor/hooks/rules-after-edit.ts", "matcher": "Write" }
		],
		"stop": [
			{ "command": "bun run vet --quiet" }
		]
	}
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
	const root = await mkdtemp(join(tmpdir(), "rv-migrate-"));
	for (const [path, content] of Object.entries(FIXTURE_FILES)) {
		await Bun.write(resolve(root, path), content);
	}
	return root;
}

export async function writeConfig(
	root: string,
	form: "json" | "jsonc" | "ts" | "ambiguous",
): Promise<void> {
	let paths: readonly string[];
	if (form === "ambiguous") paths = [".oxlintrc.json", "oxlint.config.ts"];
	else if (form === "json") paths = [".oxlintrc.json"];
	else if (form === "jsonc") paths = [".oxlintrc.jsonc"];
	else paths = ["oxlint.config.ts"];
	for (const path of paths) {
		const content = CONFIG_FILES[path];
		if (content !== undefined) await Bun.write(resolve(root, path), content);
	}
}

export async function destroyFixture(root: string): Promise<void> {
	await rm(root, { recursive: true, force: true });
}
