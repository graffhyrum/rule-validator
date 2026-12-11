import path from "node:path";
import { describe, expect, it } from "bun:test";
import { Glob } from "bun";
import { RULES } from "../../support/rules/rules.js";
import { AST_RULES } from "./all-rules.js";

import { readASTRule } from "./rule.ts";
import { readRule } from "../../scan/text/violation-view.ts";

const INFRA_FILES = new Set([
	"index.ts",
	"rule.ts",
	"runner.ts",
	"test-helpers.ts",
	"replaceable-fs-symbols.ts",
	"fs-module-specifiers.ts",
	"write-file-non-bun-flag.ts",
	"copy-file-flags.ts",
	"fs-file-bindings.ts",
]);
describe("AST_RULES registration guard", () => {
	it("every rule exported from src/rules is registered in AST_RULES", async () => {
		const registeredNames = new Set(AST_RULES.map((r) => readASTRule(r)[0]));
		const ruleFiles = await collectRuleFiles();
		for (const file of ruleFiles) {
			const basename = path.basename(file);
			const rel = path.relative(import.meta.dir, path.resolve(file)).replaceAll("\\", "/");
			const mod = await import(rel.startsWith(".") ? rel : `./${rel}`);
			const exportedRules = Object.values(mod).filter(
				(
					v,
				): v is {
					name: string;
				} => typeof v === "object" && v !== null && "name" in v && "visit" in v,
			);
			for (const rule of exportedRules) {
				expect(
					registeredNames.has(rule.name),
					`Rule "${rule.name}" from ${file} is not registered in AST_RULES`,
				).toBe(true);
			}
		}
	});
});
describe("AST_RULES severity contract", () => {
	it("every AST rule that has a regex counterpart shares the same severity", () => {
		const regexRulesBySeverity = buildRegexSeverityMap();
		const mismatches = findSeverityMismatches(regexRulesBySeverity);
		expect(mismatches).toEqual([]);
	});
});
function buildRegexSeverityMap(): Map<string, string> {
	const map = new Map<string, string>();
	for (const rule of RULES) {
		map.set(readRule(rule)[0], readRule(rule)[3]);
	}
	return map;
}
function findSeverityMismatches(regexSeverity: Map<string, string>): string[] {
	const mismatches: string[] = [];
	for (const astRule of AST_RULES) {
		const regexSev = regexSeverity.get(readASTRule(astRule)[0]);
		if (regexSev !== undefined && regexSev !== readASTRule(astRule)[2]) {
			mismatches.push(`${readASTRule(astRule)[0]}: AST="${readASTRule(astRule)[2]}" regex="${regexSev}"`);
		}
	}
	return mismatches;
}
async function collectRuleFiles(): Promise<string[]> {
	const glob = new Glob("src/rules/**/*.ts");
	const files: string[] = [];
	for await (const file of glob.scan({ cwd: process.cwd() })) {
		if (isRuleFile(file)) files.push(file);
	}
	return files;
}
function isRuleFile(file: string): boolean {
	const basename = path.basename(file);
	return !(
		INFRA_FILES.has(basename) ||
		basename.endsWith(".test.ts") ||
		basename.startsWith("all-rules") ||
		file.includes("/__fixtures__/")
	);
}
