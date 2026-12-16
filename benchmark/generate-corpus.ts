/**
 * Deterministic generator for the rule-validator vs oxlint-plugin benchmark corpus.
 *
 * Run from the repo root (or anywhere; paths are resolved from this file):
 *   bun benchmark/generate-corpus.ts
 *
 * Writes only under benchmark/corpus/:
 *   unit-NNN.ts / unit-NNN.test.ts  parse-valid TypeScript fixtures
 *   files.txt                      sorted relative paths for --files-from
 *   manifest.json                  expected canonical rule ids per file
 *
 * Findings are taken from the baseline CLI itself and deduplicated by
 * (file, line, rule), because the baseline reports regex and AST findings for
 * the same site at different columns.
 */
import { mkdir, readdir, unlink, writeFile } from "node:fs/promises";
import path from "node:path";

const ROOT = path.resolve(import.meta.dir, "..");
const CORPUS = path.join(ROOT, "benchmark", "corpus");
const FILES_FROM = path.join(CORPUS, "files.txt");
const MANIFEST = path.join(CORPUS, "manifest.json");
const REPLICATIONS = 25;
const TARGET_LOC = 150;
const GENERATED_NAME = /^(unit-\d+\.test\.ts|unit-\d+\.ts|files\.txt|manifest\.json)$/;

const RULE_IDS = [
	"arktype-schema-strings",
	"no-expect-typeof-tobe",
	"no-non-null-assertion",
	"no-raw-locator-in-spec",
	"no-raw-response-in-elysia",
	"no-static-classes",
	"no-toBeInstanceOf",
	"no-unknown-as-cast",
	"no-waitForTimeout",
	"prefer-bun-file-io",
	"template-literals-only",
	"type-predicate-name",
].sort();

interface Template {
	readonly id: string;
	readonly body: (tag: string) => string[];
}

const TEMPLATES: readonly Template[] = [
	{
		id: "clean",
		body: (tag) => [
			'import { Elysia } from "elysia";',
			'import { test } from "@playwright/test";',
			'import { type } from "arktype";',
			"",
			`const suffix = "${tag}";`,
			"const a = 1;",
			"const b = 2;",
			"const total = a + b;",
			"const greeting = `Hello, ${suffix}`;",
			"",
			"export class InstanceKeeper {",
			"  private count = 0;",
			"  increment(): number {",
			"    this.count += 1;",
			"    return this.count;",
			"  }",
			"}",
			"",
			"const typed: { id: number } = { id: 1 };",
			"declare function assertDefined<T>(value: T): asserts value is NonNullable<T>;",
			"declare const maybe: string | undefined;",
			"assertDefined(maybe);",
			"const text = maybe.toString();",
			"",
			"declare function expect(x: unknown): {",
			"  toBe(value: unknown): void;",
			"  toBeInstanceOf(ctor: unknown): void;",
			"};",
			"declare const value: unknown;",
			"declare const ArkErrors: new () => Error;",
			"declare const errors: unknown;",
			"expect(value).toBe(42);",
			"expect(errors).toBeInstanceOf(ArkErrors);",
			"",
			"function isString(x: unknown): x is string {",
			'  return typeof x === "string";',
			"}",
			"function hasName(x: unknown): x is { name: string } {",
			"  return true;",
			"}",
			"function assertString(x: unknown): asserts x is string {",
			'  if (typeof x !== "string") throw new Error();',
			"}",
			"",
			'const GoodSchema = type("string.email >= 5");',
			'const DateSchema = type("Date");',
			'const app = new Elysia().get("/", () => ({ ok: true, unit: suffix }));',
			"",
			`test.describe("clean ${tag}", () => {`,
			'  test("auto waits and roles", async ({ page }) => {',
			'    await page.waitForSelector("#ready");',
			'    await page.getByRole("button", { name: "Save" }).click();',
			"  });",
			"});",
			"",
			'const disk = await Bun.file("p").text();',
			'await Bun.write("p", disk);',
		],
	},
	{
		id: "dirty",
		body: (tag) => [
			'import { Elysia } from "elysia";',
			'import { test, expect } from "@playwright/test";',
			'import { readFileSync } from "node:fs";',
			'import { type } from "arktype";',
			"",
			`const suffix = "${tag}";`,
			"declare const value: unknown;",
			"declare const maybe: string | undefined;",
			"",
			`test.describe("dirty ${tag}", () => {`,
			'  test("every rule", async ({ page }) => {',
			"    await page.waitForTimeout(25);",
			'    await page.locator("#raw").click();',
			'    const label = "unit" + suffix;',
			'    expect(typeof value).toBe("string");',
			"    expect(value).toBeInstanceOf(String);",
			"  });",
			"});",
			"",
			"export class DirtyImpl { static run() {} }",
			"const casted = value as unknown as string;",
			"const secondCast = maybe as unknown as string;",
			"const v = maybe!;",
			"function wrongPredicate(x: unknown): x is string {",
			'  return typeof x === "string";',
			"}",
			'const BadOrder = type("string.min(5).email");',
			'const BadInstance = type("instanceof Date");',
			'const Nested = type({ nested: type("string.min(1).email") });',
			'const raw = readFileSync("p");',
			'const utf8 = readFileSync("p", { encoding: "utf8" });',
			'const app = new Elysia().get("/", () => new Response("raw"));',
		],
	},
	{
		id: "exceptions",
		body: (_tag) => [
			'import { readFileSync, copyFile, writeFileSync } from "node:fs";',
			'import { Elysia } from "elysia";',
			'import type { type } from "arktype";',
			"",
			"declare function expect(x: unknown): {",
			"  toBeInstanceOf(ctor: unknown): void;",
			"};",
			"declare const ArkErrors: new () => Error;",
			"declare const errors: unknown;",
			"declare const path: string;",
			"declare const data: string;",
			"declare const COPYFILE_EXCL: number;",
			"declare const proc: { stdout: ReadableStream };",
			"declare const page: { locator(s: string): { click(): Promise<void> } };",
			"declare const a: number;",
			"declare const b: number;",
			"",
			"expect(errors).toBeInstanceOf(ArkErrors);",
			"const streamed = new Response(proc.stdout).text();",
			"async function pomAction() {",
			'  await page.locator("#raw").click();',
			"}",
			"const total = a + b;",
			'const b64 = readFileSync(path, "base64");',
			'const hex = readFileSync(path, { encoding: "hex" });',
			'copyFile("src", "dest", COPYFILE_EXCL);',
			'writeFileSync(path, data, { flag: "ax" });',
			'const typeOnly = type("string.min(5).email");',
			"function existsSync(p: string) { return p.length > 0; }",
			'const locallyChecked = existsSync("p");',
			"class Empty {}",
			"class CtorOnly { constructor() {} }",
			'const app = new Elysia().get("/", () => ({ ok: true }));',
		],
	},
	{
		id: "fs-aliases",
		body: (tag) => [
			'import { readFileSync as rf } from "node:fs";',
			'import * as fs from "fs";',
			'import { promises as fsp } from "fs";',
			'const { readFileSync } = require("fs");',
			"",
			`const unit = "${tag}";`,
			'const aliased = rf("p");',
			'const namespaced = fs.readFileSync("p");',
			'const promised = fsp.readFile("p");',
			'const destructured = readFileSync("p");',
		],
	},
	{
		id: "fs-default",
		body: (tag) => [
			'import fs from "node:fs";',
			"",
			`const unit = "${tag}";`,
			'const imported = fs.readFileSync("p");',
		],
	},
	{
		id: "fs-import-equals",
		body: (tag) => [
			'import fs = require("fs");',
			"",
			`const unit = "${tag}";`,
			'const imported = fs.readFileSync("p");',
		],
	},
	{
		id: "arktype",
		body: (tag) => [
			'import { type } from "arktype";',
			"",
			`const unit = "${tag}";`,
			'const BadOrder = type("string.min(5).email");',
			'const BadInstance = type("instanceof Date");',
			'const GoodOrder = type("string.email >= 5");',
			'const GoodBuiltin = type("Date");',
			'const GoodEmail = type("string.email");',
			'const Nested = type({ nested: type("string.min(1).email") });',
		],
	},
	{
		id: "asserts",
		body: (tag) => [
			"declare function expect(x: unknown): {",
			"  toBe(value: unknown): void;",
			"  toBeInstanceOf(ctor: unknown): void;",
			"};",
			"declare const value: unknown;",
			"declare const maybe: string | undefined;",
			"declare const ArkErrors: new () => Error;",
			"declare const errors: unknown;",
			"declare function assertDefined<T>(v: T): asserts v is NonNullable<T>;",
			"",
			`const unit = "${tag}";`,
			"assertDefined(maybe);",
			"expect(value).toBe(42);",
			'expect(typeof value).toBe("string");',
			"expect(value).toBeInstanceOf(String);",
			"expect(errors).toBeInstanceOf(ArkErrors);",
			"const bang = maybe!;",
		],
	},
	{
		id: "classes",
		body: (tag) => [
			`const unit = "${tag}";`,
			"export class UtilsImpl {",
			"  static first() {}",
			"  static second() {}",
			"}",
			"export class GoodService {",
			"  private count = 0;",
			"  increment(): number {",
			"    this.count += 1;",
			"    return this.count;",
			"  }",
			"}",
			"class Empty {}",
			"class CtorOnly { constructor() {} }",
		],
	},
	{
		id: "strings",
		body: (tag) => [
			"declare const a: number;",
			"declare const b: number;",
			"function type(schema: string) { return schema; }",
			"",
			`const suffix = "${tag}";`,
			'const ignoredLocalType = type("string.min(5).email");',
			'const label = "unit" + suffix;',
			'const pair = "a" + "b";',
			"const total = a + b;",
			"const templated = `unit-${suffix}`;",
		],
	},
	{
		id: "predicates",
		body: (tag) => [
			`const unit = "${tag}";`,
			"function wrongGuard(x: unknown): x is string {",
			'  return typeof x === "string";',
			"}",
			'const wrongArrow = (x: unknown): x is string => typeof x === "string";',
			"function isString(x: unknown): x is string {",
			'  return typeof x === "string";',
			"}",
			"function hasName(x: unknown): x is { name: string } {",
			"  return true;",
			"}",
			"function assertDefined<T>(x: T): asserts x is NonNullable<T> {",
			"  if (x == null) throw new Error();",
			"}",
		],
	},
	{
		id: "playwright-spec",
		body: (tag) => [
			'import { test } from "@playwright/test";',
			"",
			`const unit = "${tag}";`,
			`test.describe("spec ${tag}", () => {`,
			'  test("raw waits and locators", async ({ page }) => {',
			"    await page.waitForTimeout(50);",
			'    await page.locator("#raw").fill("x");',
			'    await page.getByRole("button", { name: "Save" }).click();',
			"  });",
			"});",
		],
	},
];

function render(template: Template, tag: string): string {
	const lines = [
		`// rule-validator benchmark corpus unit ${tag} (${template.id})`,
		...template.body(tag),
	];
	for (let n = 1; lines.length < TARGET_LOC; n++) {
		lines.push(`// corpus unit ${tag} ${template.id} padding ${n} deterministic filler`);
	}
	return `${lines.join("\n")}\n`;
}

function padLabel(value: number): string {
	return String(value).padStart(3, "0");
}

function isTestFile(index: number): boolean {
	return index % 7 === 0;
}

interface GeneratedFile {
	readonly rel: string;
	readonly content: string;
}

function buildFiles(): GeneratedFile[] {
	const files: GeneratedFile[] = [];
	for (let index = 1; index <= REPLICATIONS * TEMPLATES.length; index++) {
		const tag = padLabel(index);
		const template = TEMPLATES[(index - 1) % TEMPLATES.length];
		if (template === undefined) throw new Error("template lookup failed");
		const name = `unit-${tag}${isTestFile(index) ? ".test.ts" : ".ts"}`;
		files.push({ rel: `benchmark/corpus/${name}`, content: render(template, tag) });
	}
	return files;
}

function countLoc(content: string): number {
	return content.endsWith("\n") ? content.split("\n").length - 1 : content.split("\n").length;
}

interface BaselineViolation {
	readonly file: string;
	readonly line: number;
	readonly rule: string;
}

async function baselineFindings(rels: readonly string[]): Promise<{
	byFile: Map<string, Set<string>>;
	byRule: Map<string, number>;
	total: number;
}> {
	const child = Bun.spawn({
		cmd: ["bun", "run", "src/cli/cli.ts", "--json", "--files-from", "benchmark/corpus/files.txt"],
		cwd: ROOT,
		stdout: "pipe",
		stderr: "pipe",
	});
	const [stdout, stderr] = await Promise.all([
		new Response(child.stdout).text(),
		new Response(child.stderr).text(),
	]);
	await child.exited;
	let parsed: { violations?: BaselineViolation[] };
	try {
		parsed = JSON.parse(stdout);
	} catch {
		throw new Error(
			`baseline CLI did not emit JSON (exit ${child.exitCode}): ${stderr}\n${stdout}`,
		);
	}
	const byFile = new Map<string, Set<string>>();
	const byRule = new Map<string, number>();
	const seen = new Set<string>();
	for (const violation of parsed.violations ?? []) {
		const key = `${violation.file}\u0000${violation.line}\u0000${violation.rule}`;
		if (seen.has(key)) continue;
		seen.add(key);
		const rules = byFile.get(violation.file) ?? new Set<string>();
		rules.add(violation.rule);
		byFile.set(violation.file, rules);
		byRule.set(violation.rule, (byRule.get(violation.rule) ?? 0) + 1);
	}
	for (const rel of rels) {
		if (!byFile.has(rel)) byFile.set(rel, new Set<string>());
	}
	return { byFile, byRule, total: seen.size };
}

async function main(): Promise<void> {
	await mkdir(CORPUS, { recursive: true });
	for (const entry of await readdir(CORPUS)) {
		if (GENERATED_NAME.test(entry)) await unlink(path.join(CORPUS, entry));
	}

	const files = buildFiles();
	await Promise.all(files.map((file) => writeFile(path.join(ROOT, file.rel), file.content)));
	const rels = files.map((file) => file.rel).sort();
	await writeFile(FILES_FROM, `${rels.join("\n")}\n`);

	const { byFile, byRule, total } = await baselineFindings(rels);
	const manifest: { files: Record<string, { rules: string[] }> } = {
		files: Object.fromEntries(
			rels.map((rel) => {
				const rules = [...(byFile.get(rel) ?? [])].sort();
				return [rel, { rules }];
			}),
		),
	};
	await writeFile(MANIFEST, `${JSON.stringify(manifest, null, 2)}\n`);

	const totalLoc = files.reduce((sum, file) => sum + countLoc(file.content), 0);
	console.log(`files: ${files.length}`);
	console.log(`LoC: ${totalLoc}`);
	console.log(`expected findings (deduped by file+line+rule): ${total}`);
	console.log("by rule:");
	for (const rule of RULE_IDS) console.log(`  ${rule}: ${byRule.get(rule) ?? 0}`);
}

await main();
