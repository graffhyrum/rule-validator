import { describe, expect, it } from "bun:test";
import path from "node:path";
import * as ts from "typescript";
import { asRelativePosix } from "../../support/paths/paths.ts";
import type { AnalyzerContext } from "../../typescript/compiler.js";
import { runRules } from "./runner.js";
import { templateLiteralsOnlyRule } from "../style/template-literals-only.js";
import { noNonNullAssertionRule } from "../assert/no-non-null-assertion.js";
import { readNodeLocation } from "../../typescript/compiler.ts";
import { readASTRule } from "../registry/rule.ts";
import { readFoundViolation, readRuleResult } from "./runner.ts";

function makeAnalyzer(files: Record<string, string>): AnalyzerContext {
	const sourceFiles = new Map<string, ts.SourceFile>();
	for (const [name, code] of Object.entries(files)) {
		sourceFiles.set(name, ts.createSourceFile(name, code, ts.ScriptTarget.Latest, true));
	}
	return { sourceFiles };
}

describe("runRules", () => {
	it("returns empty array when sourceFiles map is empty", () => {
		const analyzer = makeAnalyzer({});
		const results = runRules({ analyzer, rules: [templateLiteralsOnlyRule] });
		expect(results).toEqual([]);
	});

	it("returns separate results for each file containing violations", () => {
		const analyzer = makeAnalyzer({
			"a.ts": `const x = "hello" + name;`,
			"b.ts": `const y = "world" + name;`,
		});
		const results = runRules({ analyzer, rules: [templateLiteralsOnlyRule] });
		expect(results.length).toBe(2);
		const files = results.map((r) => readRuleResult(r)[0]).sort();
		expect(files).toEqual([asRelativePosix("a.ts"), asRelativePosix("b.ts")]);
	});

	it("emits relative posix file when analyzer keys are absolute", () => {
		const absA = path.join(process.cwd(), "src", "a.ts");
		const analyzer = makeAnalyzer({
			[absA]: `const x = "hello" + name;`,
		});
		const results = runRules({ analyzer, rules: [templateLiteralsOnlyRule] });
		expect(results).toHaveLength(1);
		expect((() => { const _v = results[0]; return _v == null ? undefined : readRuleResult(_v)[0]; })() as string).toBe("src/a.ts");
	});

	it("skips a rule for files matching ruleExcludes patterns", () => {
		const analyzer = makeAnalyzer({
			"src/utils.ts": `const x = "hello" + name;`,
		});
		const ruleExcludes = {
			"template-literals-only": { exclude: ["src/utils.ts"] },
		};
		const results = runRules({ analyzer, rules: [templateLiteralsOnlyRule], ruleExcludes });
		expect(results).toEqual([]);
	});

	it("excludes only the matching rule, not all rules", () => {
		const analyzer = makeAnalyzer({
			"src/code.ts": `const x = "hello" + name;\nconst y = value!;`,
		});
		const ruleExcludes = {
			"template-literals-only": { exclude: ["src/code.ts"] },
		};
		const results = runRules({
			analyzer,
			rules: [templateLiteralsOnlyRule, noNonNullAssertionRule],
			ruleExcludes,
		});
		const violations = results.flatMap((r) => readRuleResult(r)[1]);
		const ruleNames = violations.map((v) => readASTRule(readFoundViolation(v)[0])[0]);
		expect(ruleNames).not.toContain("template-literals-only");
		expect(ruleNames).toContain("no-non-null-assertion");
	});

	it("populates FoundViolation with severity, message, and code fields", () => {
		const analyzer = makeAnalyzer({
			"test.ts": `const x = value!;`,
		});
		const results = runRules({ analyzer, rules: [noNonNullAssertionRule] });
		expect(results.length).toBe(1);
		const violation = (() => { const _v = results[0]; return _v == null ? undefined : readRuleResult(_v)[1]; })()?.[0];
		expect(violation).toBeDefined();
		expect((() => { const _v = violation; return _v == null ? undefined : readFoundViolation(_v)[3]; })()).toBe("error");
		expect((() => { const _v = violation; return _v == null ? undefined : readFoundViolation(_v)[2]; })()).toContain("non-null assertion");
		expect((() => { const _v = violation; return _v == null ? undefined : readFoundViolation(_v)[4]; })()).toContain("value!");
		expect(readNodeLocation((() => { const _v = violation; return _v == null ? undefined : readFoundViolation(_v)[1]; })())[0]).toBeGreaterThan(0);
	});
});
