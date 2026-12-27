import { describe, expect, it } from "bun:test";
import { RuleTester } from "oxlint/plugins-dev";
import {
	FS_TRIGGER_REPLACEMENTS,
	FS_TRIGGER_SYMBOLS,
	fsMessage,
	type FsCallShape,
} from "./helpers/fs-triggers.ts";
import plugin, { type RuleName } from "./plugin.ts";

interface TestCase {
	readonly rule: RuleName;
	readonly valid: string;
	readonly invalid: string;
}

const FIXTURES = (await Bun.file(new URL("./fixtures/cases.json", import.meta.url)).json()) as {
	readonly existsNamespace: string;
};

RuleTester.describe = describe;
const runTest = (name: string, testFn: () => void): void => {
	it(name, testFn);
};
RuleTester.it = runTest;

const tester = new RuleTester({ languageOptions: { parserOptions: { lang: "ts" } } });

const cases = [
	{
		rule: "no-wait-for-timeout",
		invalid: "page.waitForTimeout(10);",
		valid: "await page.waitForSelector('#ready');",
	},
	{
		rule: "template-literals-only",
		invalid: "const label = \"id\" + value;",
		valid: "const total = left + right;",
	},
	{
		rule: "no-static-classes",
		invalid: "class MathUtils { static add(a: number, b: number) { return a + b; } }",
		valid: "class Counter { count = 0; increment() { this.count++; } }",
	},
	{
		rule: "no-expect-typeof-tobe",
		invalid: "expect(typeof value).toBe(\"string\");",
		valid: "expect(value).toBe(\"ok\");",
	},
	{
		rule: "no-to-be-instance-of",
		invalid: "expect(value).toBeInstanceOf(Error);",
		valid: "expect(errors).toBeInstanceOf(ArkErrors);",
	},
	{
		rule: "no-unknown-as-cast",
		invalid: "const forced = value as unknown as string;",
		valid: "const count = Number.parseInt(raw, 10);",
	},
	{
		rule: "no-raw-response-in-elysia",
		invalid: "import { Elysia } from \"elysia\";\nnew Response(\"raw\");",
		valid: "import { Elysia } from \"elysia\";\nnew Response(proc.stdout).text();",
	},
	{
		rule: "no-raw-locator-in-spec",
		invalid: "test.describe(\"spec\", () => { page.locator(\"#raw\").click(); });",
		valid: "const raw = page.locator(\"#raw\");",
	},
	{
		rule: "arktype-schema-strings",
		invalid: "import { type } from \"arktype\";\nconst bad = type(\"string.min(5).email\");",
		valid: "import { type } from \"arktype\";\nconst good = type(\"string.email >= 5\");",
	},
	{
		rule: "type-predicate-name",
		invalid: "function checkUser(value: unknown): value is { id: string } { return true; }",
		valid: "function isUser(value: unknown): value is { id: string } { return true; }",
	},
	{
		rule: "type-predicate-name",
		invalid: "const checkUser = (value: unknown): value is { id: string } => true;",
		valid: "const ids = [null, \"a\"].filter((id): id is string => id !== null);",
	},
	{
		rule: "type-predicate-name",
		invalid:
			"const checkUser = ((value: unknown): value is string => typeof value === \"string\") satisfies ((value: unknown) => boolean);",
		valid:
			"const ids = [null, \"a\"].filter(((id): id is string => id !== null) satisfies (id: unknown) => boolean);",
	},
	{
		rule: "type-predicate-name",
		invalid:
			"const checkUser = ((value: unknown): value is string => typeof value === \"string\") as (value: unknown) => boolean;",
		valid:
			"const ids = [null, \"a\"].filter(((id): id is string => id !== null) as (id: unknown) => boolean);",
	},
	{
		rule: "prefer-bun-file-io",
		invalid: "import { readFileSync } from \"node:fs\";\nconst text = readFileSync(\"path\");",
		valid: "const text = await Bun.file(\"path\").text();",
	},
] as const satisfies readonly TestCase[];

const bindingCases = [
	{
		rule: "arktype-schema-strings",
		invalid:
			"import { type } from \"arktype\";\nconst schema = type({ raw: \"instanceof Date\" });",
		valid: "import { type } from \"arktype\";\nconst schema = type({ raw: \"Date\" });",
	},
	{
		rule: "prefer-bun-file-io",
		invalid: "const { readFileSync: rf } = require(\"node:fs\");\nrf(\"path\");",
		valid: "import * as fs from \"node:fs\";\nawait Bun.file(\"path\").text(); void fs;",
	},
	{
		rule: "prefer-bun-file-io",
		invalid: FIXTURES.existsNamespace,
		valid: "import fs = require(\"fs\");\nawait Bun.file(\"path\").text(); void fs;",
	},
	{
		rule: "prefer-bun-file-io",
		invalid: "import { writeFileSync } from \"node:fs\";\nwriteFileSync(\"path\", \"data\");",
		valid: "import { writeFileSync } from \"node:fs\";\nwriteFileSync(\"path\", \"data\", { flag: \"ax\" });",
	},
	{
		rule: "prefer-bun-file-io",
		invalid: "import { copyFile } from \"node:fs\";\ncopyFile(\"a\", \"b\");",
		valid: "import { copyFile } from \"node:fs\";\ncopyFile(\"a\", \"b\", 1);",
	},
	{
		rule: "prefer-bun-file-io",
		invalid: "import { readFileSync } from \"node:fs\";\nreadFileSync(\"path\");",
		valid: "import { readFileSync } from \"node:fs\";\nreadFileSync(\"path\", { encoding: \"base64\" });",
	},
] as const satisfies readonly TestCase[];

const guardCases = [
	{
		invalid: "readFileSync(\"path\", \"utf8\");",
		valid: [
			"readFileSync(\"path\", \"latin1\");",
			"readFileSync(\"path\", \"utf16le\");",
			"readFileSync(\"path\", \"base64\");",
			"readFileSync(\"path\", { encoding: \"hex\" });",
			"readFileSync(\"path\", { flag: \"r+\" });",
			"readFileSync(\"path\", encoding);",
			"readFile(\"path\", encoding);",
			"readFileSync(\"path\", { encoding });",
			"readFileSync(\"path\", { ...options });",
			"readFileSync(\"path\", options);",
			"readFileSync(\"path\", cond ? \"utf8\" : encoding);",
			"readFile(...args);",
		],
	},
	{
		invalid: "writeFile(\"path\", \"data\", { flag: \"w\" });",
		valid: [
			"writeFile(\"path\", \"data\", { flag: \"a\" });",
			"writeFile(\"path\", \"data\", { flag: \"ax\" });",
			"writeFile(\"path\", \"data\", { flag: \"wx\" });",
			"writeFile(\"path\", \"data\", { mode: 0o755 });",
			"writeFile(\"path\", \"data\", { encoding: \"latin1\" });",
			"writeFile(\"path\", \"data\", options);",
			"writeFileSync(\"path\", \"data\", options);",
			"writeFile(\"path\", \"data\", { flag });",
			"writeFile(\"path\", \"data\", { encoding });",
			"writeFile(\"path\", \"data\", { ...options });",
			"writeFile(\"path\", \"data\", cond ? { flag: \"w\" } : options);",
			"writeFile(\"path\", \"data\", { flag: \"wx\" } as const);",
			"writeFile(\"path\", \"data\", cb);",
		],
	},
	{
		invalid: "copyFileSync(\"a\", \"b\");",
		valid: ["copyFileSync(\"a\", \"b\", 1);"],
	},
	{
		invalid: "stat(\"path\");",
		valid: ["lstat(\"path\");", "lstatSync(\"path\");", "readdirSync(\"path\");", "rmSync(\"path\");"],
	},
	{
		invalid: "statSync(\"path\");",
		valid: ["lstatSync(\"path\");", "readdirSync(\"path\");", "rmSync(\"path\");"],
	},
] as const;

for (const testCase of [...cases, ...bindingCases]) {
	tester.run(testCase.rule, plugin.rules[testCase.rule], {
		valid: [testCase.valid],
		invalid: [{ code: testCase.invalid, errors: 1 }],
	});
}

for (const group of guardCases) {
	const code = (call: string) => `import * as fs from "node:fs";\nfs.${call}`;
	tester.run("prefer-bun-file-io", plugin.rules["prefer-bun-file-io"], {
		valid: group.valid.map(code),
		invalid: [{ code: code(group.invalid), errors: 1 }],
	});
}

tester.run("prefer-bun-file-io", plugin.rules["prefer-bun-file-io"], {
	valid: [
		`import { writeFile } from "node:fs/promises";
export const nodeLockPort = {
	writeFile: (path: string, contents: string, options?: { readonly flag: "wx" }) =>
		writeFile(path, contents, options),
};`,
		`import { writeFile } from "node:fs";
type Opts = { readonly flag: "wx" };
declare const options: Opts;
writeFile("path", "data", options);`,
		`import { writeFile } from "node:fs";
import type { WriteFileOptions } from "node:fs";
declare const options: WriteFileOptions;
writeFile("path", "data", options);`,
	],
	invalid: [],
});

tester.run("prefer-bun-file-io", plugin.rules["prefer-bun-file-io"], {
	valid: [],
	invalid: [
		{
			code: `import { writeFile, writeFileSync } from "node:fs";
declare const cb: () => void;
writeFile("path", "data", cb);
writeFileSync("path", "data", cb);`,
			errors: 2,
		},
		{
			code: `import { writeFile } from "node:fs";
const cb = () => {};
writeFile("path", "data", cb);`,
			errors: 1,
		},
		{
			code: `import { writeFile } from "node:fs";
function cb() {}
writeFile("path", "data", cb);`,
			errors: 1,
		},
		{
			code: `import { writeFile, writeFileSync } from "node:fs";
type Cb = () => void;
declare const cb: Cb;
writeFile("path", "data", cb);
writeFileSync("path", "data", cb);`,
			errors: 2,
		},
		{
			code: `import { writeFile, writeFileSync } from "node:fs";
declare const cb: NodeJS.NoParamCallback;
writeFile("path", "data", cb);
writeFileSync("path", "data", cb);`,
			errors: 2,
		},
	],
});

const FIX_CASES = (await Bun.file(new URL("./fixtures/fs-fix-cases.json", import.meta.url)).json()) as readonly {
	readonly code: string;
	readonly output: string | null;
	readonly errors?: number;
}[];

for (const fixCase of FIX_CASES) {
	tester.run("prefer-bun-file-io", plugin.rules["prefer-bun-file-io"], {
		valid: [],
		invalid: [{ ...fixCase, errors: fixCase.errors ?? 1 }],
	});
}

const NODE_TYPES_FILE = new URL("./fixtures/node-types/run.ts", import.meta.url).pathname;
const BUN_TYPES_FILE = new URL("./fixtures/bun-types/load.ts", import.meta.url).pathname;
const FS_FILE_HELPER = new URL("./rules/fs-file.ts", import.meta.url).pathname;

tester.run("prefer-bun-file-io", plugin.rules["prefer-bun-file-io"], {
	valid: [
		{
			code: '#!/usr/bin/env node\nimport { readFileSync } from "node:fs";\nreadFileSync("path", "utf8");',
			filename: "node-shebang.ts",
		},
		{
			code: 'import fs from "node:fs";\nexport async function check(configFile: string): Promise<string> {\n\treturn fs.readFileSync(configFile, "utf8");\n}',
			filename: NODE_TYPES_FILE,
		},
		'import { readFileSync } from "node:fs";\ndeclare const ctx: { skill: { transform: (fn: (e: unknown) => void) => Promise<void> } };\nfunction addSkills(e: unknown) {\n\treadFileSync("path", "utf8");\n\tvoid e;\n}\nawait ctx.skill.transform((e) => addSkills(e));',
		'import { readFileSync } from "node:fs";\nexport function readJsonFile(path: string): string {\n\treturn readFileSync(path, "utf8");\n}',
		'import { readFileSync } from "node:fs";\nconst port: FilesPort = {\n\tread(path: string): string {\n\t\treturn readFileSync(path, "utf8");\n\t},\n};',
		{
			code: await Bun.file(FS_FILE_HELPER).text(),
			filename: FS_FILE_HELPER,
		},
	],
	invalid: [
		{
			code: '#!/usr/bin/env bun\nimport { readFileSync } from "node:fs";\nreadFileSync("path", "utf8");',
			filename: "bun-shebang.ts",
			errors: 1,
			output: null,
		},
		{
			code: 'import { readFile } from "node:fs/promises";\nexport async function load(path: string): Promise<string> {\n\treturn await readFile(path, "utf8");\n}',
			filename: BUN_TYPES_FILE,
			errors: 1,
			output:
				'import { readFile } from "node:fs/promises";\nexport async function load(path: string): Promise<string> {\n\treturn await Bun.file(path).text();\n}',
		},
		{
			code: 'import { readFileSync } from "node:fs";\nfunction load(): string {\n\treturn readFileSync("p", "utf8");\n}',
			errors: 1,
			output:
				'import { readFileSync } from "node:fs";\nasync function load(): Promise<string> {\n\treturn await Bun.file("p").text();\n}',
		},
		{
			code: 'import { readFileSync } from "node:fs";\nexport async function load(path: string): Promise<string> {\n\treturn readFileSync(path, "utf8");\n}',
			errors: 1,
			output:
				'import { readFileSync } from "node:fs";\nexport async function load(path: string): Promise<string> {\n\treturn await Bun.file(path).text();\n}',
		},
		{
			code: 'import { readFileSync } from "node:fs";\nfunction load(): string {\n\treturn readFileSync("p", "utf8");\n}\nconsole.log(load);',
			errors: 1,
			output:
				'import { readFileSync } from "node:fs";\nasync function load(): Promise<string> {\n\treturn await Bun.file("p").text();\n}\nconsole.log(load);',
		},
		{
			code: 'import { readFileSync } from "node:fs";\nfunction load(): string {\n\treturn readFileSync("p", "utf8");\n}\nregister(load);',
			errors: 1,
			output:
				'import { readFileSync } from "node:fs";\nasync function load(): Promise<string> {\n\treturn await Bun.file("p").text();\n}\nregister(load);',
		},
	],
});

describe("prefer-bun-file-io trigger table", () => {
	it("documents every trigger in README.md", async () => {
		const readme = await Bun.file(new URL("../README.md", import.meta.url)).text();
		const rows = readme
			.split("\n")
			.filter((line) => line.startsWith("| `"))
			.map((line) => line.split("|")[1]?.trim().replaceAll("`", "") ?? "");
		for (const symbol of FS_TRIGGER_SYMBOLS) {
			expect(rows).toContain(symbol);
		}
	});

	it("emits message from the same trigger table", () => {
		const fakeCall = (): FsCallShape => ({ arguments: [] });
		for (const [index, symbol] of FS_TRIGGER_SYMBOLS.entries()) {
			const message = fsMessage(symbol, fakeCall());
			const replacement = FS_TRIGGER_REPLACEMENTS[index];
			if (replacement === undefined) throw new Error(`missing replacement for ${symbol}`);
			const alternatives = replacement.split(" / ");
			expect(alternatives.some((part) => message.includes(part))).toBe(true);
			expect(message).toContain(symbol);
		}
	});
});
