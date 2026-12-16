// Integration test for the AST pipeline against known-bad.ts fixture.
// Bypasses runAstRules() to avoid the default __fixtures__ exclusion.
import { beforeAll, describe, expect, it, mock } from "bun:test";
import { AST_RULES } from "../../rules/registry/all-rules.ts";
import type { RuleResult } from "../../rules/run/runner.ts";
import { runRules } from "../../rules/run/runner.ts";
import { createAnalyzer , readNodeLocation} from "../../typescript/compiler.ts";
import { readFoundViolation, readRuleResult } from "../../rules/run/runner.ts";
import { readJsonViolation, readPrintableViolation, readPrintableViolationRule, readScanResult } from "../text/violation-view.ts";


const FIXTURE_PATTERN = "src/rules/__fixtures__/known-bad.ts";

type RunAstRulesFn = typeof import("./ast-scan.ts")["runAstRules"];
type RunAstRulesResult = Awaited<ReturnType<RunAstRulesFn>>;

let runAstRules: RunAstRulesFn;

async function scanFixture(): Promise<RuleResult[]> {
	const analyzer = await createAnalyzer({ pattern: FIXTURE_PATTERN });
	return runRules({ analyzer, rules: AST_RULES });
}

describe("runAstRules", () => {
	let emptyExcludeResult: RunAstRulesResult;
	let jsonResult: RunAstRulesResult;

	beforeAll(async () => {
		mock.restore();
		const mod = (await import("./ast-scan.ts?fresh" as never)) as typeof import("./ast-scan.ts");
		runAstRules = mod.runAstRules;
		emptyExcludeResult = await runAstRules(FIXTURE_PATTERN, { excludePatterns: [] });
		jsonResult = await runAstRules(FIXTURE_PATTERN, { excludePatterns: [], json: true });
	});

	it("returns violations when excludePatterns is empty", () => {
		expect(readScanResult(emptyExcludeResult)[0] + readScanResult(emptyExcludeResult)[1]).toBeGreaterThan(0);
		expect(readScanResult(emptyExcludeResult)[4]).toBeDefined();
		expect(readScanResult(emptyExcludeResult)[4]?.length).toBeGreaterThan(0);
	});

	it("collects json violations when json is true", () => {
		expect(readScanResult(jsonResult)[3]).toBeDefined();
		expect(readScanResult(jsonResult)[3]?.length).toBeGreaterThan(0);
		expect((() => { const _v = readScanResult(jsonResult)[3]?.at(0); return _v == null ? undefined : readJsonViolation(_v)[0]; })()).toContain("known-bad.ts");
	});

	it("returns zero violations when fixture is excluded by default patterns", async () => {
		const result = await runAstRules(FIXTURE_PATTERN);
		expect(readScanResult(result)[0]).toBe(0);
		expect(readScanResult(result)[1]).toBe(0);
	});

	it("toScanResult: errorCount and warningCount match displayViolations severities", () => {
		const display = readScanResult(emptyExcludeResult)[4] ?? [];
		const errors = display.filter((v) => readPrintableViolationRule(readPrintableViolation(v)[2])[1] === "error").length;
		const warnings = display.filter((v) => readPrintableViolationRule(readPrintableViolation(v)[2])[1] === "warning").length;
		expect(readScanResult(emptyExcludeResult)[0]).toBe(errors);
		expect(readScanResult(emptyExcludeResult)[1]).toBe(warnings);
	});
});

describe("AST pipeline integration — known-bad.ts", () => {
	let results: RuleResult[];

	beforeAll(async () => {
		results = await scanFixture();
	});

	it("produces violations with valid file paths, locations, and code snippets", () => {
		const totalViolations = results.reduce((sum, r) => sum + readRuleResult(r)[1].length, 0);
		expect(totalViolations).toBeGreaterThan(0);

		for (const result of results) {
			expect(readRuleResult(result)[0]).toContain("known-bad.ts");
			for (const v of readRuleResult(result)[1]) {
				expect(readNodeLocation(readFoundViolation(v)[1])[0]).toBeGreaterThan(0);
				expect(readNodeLocation(readFoundViolation(v)[1])[1]).toBeGreaterThan(0);
				// Fixture for the rule under test: a runtime typeof check is the input.
				// oxlint-disable-next-line rv/no-expect-typeof-tobe
				expect(typeof readFoundViolation(v)[4]).toBe("string");
				expect(readFoundViolation(v)[4].length).toBeGreaterThan(0);
			}
		}
	});
});
