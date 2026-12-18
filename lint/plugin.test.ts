import { describe, it } from "bun:test";
import { RuleTester } from "oxlint/plugins-dev";
import plugin, { type RuleName } from "./plugin.ts";

interface TestCase {
	readonly rule: RuleName;
	readonly valid: string;
	readonly invalid: string;
}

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
		invalid: "import * as fs from \"fs\";\nfs.existsSync(\"path\");",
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

for (const testCase of [...cases, ...bindingCases]) {
	tester.run(testCase.rule, plugin.rules[testCase.rule], {
		valid: [testCase.valid],
		invalid: [{ code: testCase.invalid, errors: 1 }],
	});
}
