import { describe, expect, it } from "bun:test";
import path from "node:path";
import * as ts from "typescript";
import type { AnalyzerContext } from "../../typescript/compiler.js";
import { AST_RULES } from "./all-rules.js";
import { runRules } from "../run/runner.js";
import { readASTRule } from "./rule.ts";
import { readFoundViolation, readRuleResult } from "../run/runner.ts";

describe("integration: rule engine against fixture files", () => {
	it("should find violations in known-bad fixture", async () => {
		const analyzer = await createFixtureAnalyzer("known-bad.ts");
		const results = runRules({ analyzer, rules: AST_RULES });

		expect(results.length).toBe(1);

		const firstResult = results[0];
		expect(firstResult).toBeDefined();
		const violations = (() => { const _v = firstResult; return _v == null ? undefined : readRuleResult(_v)[1]; })() ?? [];
		const ruleNames = new Set(violations.map((v) => readASTRule(readFoundViolation(v)[0])[0]));

		expect(ruleNames.has("no-non-null-assertion")).toBe(true);
		expect(ruleNames.has("no-unknown-as-cast")).toBe(true);
		expect(ruleNames.has("no-static-classes")).toBe(true);
		expect(ruleNames.has("template-literals-only")).toBe(true);
		expect(ruleNames.has("no-waitForTimeout")).toBe(true);
		expect(ruleNames.has("no-expect-typeof-tobe")).toBe(true);
		expect(ruleNames.has("no-toBeInstanceOf")).toBe(true);
		expect(ruleNames.has("prefer-bun-file-io")).toBe(true);
		expect(ruleNames.has("type-predicate-name")).toBe(true);
		expect(ruleNames.has("arktype-schema-strings")).toBe(true);
	});

	it("should find zero violations in known-good fixture", async () => {
		const analyzer = await createFixtureAnalyzer("known-good.ts");
		const results = runRules({ analyzer, rules: AST_RULES });

		const violations = results.flatMap((r) => readRuleResult(r)[1]);
		expect(violations).toEqual([]);
	});

	it("single-traversal produces identical output regardless of rule order", async () => {
		const analyzer = await createFixtureAnalyzer("known-bad.ts");
		const reversed = [...AST_RULES].reverse();

		const forwardViolations = runRules({ analyzer, rules: AST_RULES }).flatMap((r) => readRuleResult(r)[1]);
		const reversedViolations = runRules({ analyzer, rules: reversed }).flatMap((r) => readRuleResult(r)[1]);

		const toKey = (v: { rule: { name: string }; location: { line: number; column: number } }) =>
			`${v.rule.name}:${v.location.line}:${v.location.column}`;
		const forwardKeys = forwardViolations.map(toKey).sort();
		const reversedKeys = reversedViolations.map(toKey).sort();
		expect(forwardKeys).toEqual(reversedKeys);
	});
});

async function createFixtureAnalyzer(filename: string): Promise<AnalyzerContext> {
	const fixturePath = path.join(import.meta.dir, "..", "__fixtures__", filename);
	const content = await Bun.file(fixturePath).text();
	const sourceFile = ts.createSourceFile(fixturePath, content, ts.ScriptTarget.Latest, true);
	return {
		sourceFiles: new Map<string, ts.SourceFile>([[fixturePath, sourceFile]]),
	};
}
