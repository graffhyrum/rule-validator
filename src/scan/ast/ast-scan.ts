import path from "node:path";
import type { ProjectConfig } from "../../support/config/config.ts";
import { AST_SCAN_DEFAULT_EXCLUDES } from "../../support/paths/exclude-patterns.ts";
import type { DisplayViolation, JsonViolation, ScanResult } from "../text/index.ts";
import { toRelativePosix } from "../../support/paths/paths.ts";
import { AST_RULES } from "../../rules/registry/all-rules.ts";
import type { RuleResult } from "../../rules/run/runner.ts";
import { runRules } from "../../rules/run/runner.ts";
import {
	createAnalyzer,
	defaultAnalyzerDeps,
	readAnalyzerDeps,
	readNodeLocation,
} from "../../typescript/compiler.ts";
import { readASTRule } from "../../rules/registry/rule.ts";
import { readFoundViolation, readRuleResult } from "../../rules/run/runner.ts";

export type { JsonViolation } from "../text/index.ts";

export interface AstScanOptions {
	json?: boolean;
	excludePatterns?: readonly string[];
	config?: ProjectConfig;
}

export async function runAstRules(pattern: string, options?: AstScanOptions): Promise<ScanResult> {
	const base = options?.excludePatterns ?? AST_SCAN_DEFAULT_EXCLUDES;
	const extra = options?.config?.exclude ?? [];
	const excludePatterns = [...base, ...extra];
	const ruleExcludes = options?.config?.rules ?? {};
	const analyzer = await createAnalyzer({ pattern, excludePatterns });
	const results: RuleResult[] = runRules({ analyzer, rules: AST_RULES, ruleExcludes });
	return toScanResult(results, options?.json);
}

export async function runAstRulesForFiles(
	filePaths: readonly string[],
	options?: AstScanOptions,
): Promise<ScanResult> {
	const ruleExcludes = options?.config?.rules ?? {};
	const absolute = filePaths.map((f) => path.resolve(f));
	const analyzer = await createAnalyzer(
		{ pattern: "**", excludePatterns: [] },
		{
			listFiles: async () => absolute,
			readFile: readAnalyzerDeps(defaultAnalyzerDeps)[0],
		},
	);
	const results: RuleResult[] = runRules({ analyzer, rules: AST_RULES, ruleExcludes }).map((r) => ({
		...r,
		file: toRelativePosix(readRuleResult(r)[0]),
	}));
	return toScanResult(results, options?.json);
}

function toScanResult(results: RuleResult[], json?: boolean): ScanResult {
	let errorCount = 0;
	let warningCount = 0;
	const displayViolations: DisplayViolation[] = [];
	for (const result of results) {
		for (const v of readRuleResult(result)[1]) {
			if (readFoundViolation(v)[3] === "error") errorCount++;
			else warningCount++;
			displayViolations.push({
				file: readRuleResult(result)[0],
				line: readNodeLocation(readFoundViolation(v)[1])[0],
				column: readNodeLocation(readFoundViolation(v)[1])[1],
				rule: {
					name: readASTRule(readFoundViolation(v)[0])[0],
					message: readFoundViolation(v)[2],
					severity: readFoundViolation(v)[3],
				},
				match: readFoundViolation(v)[4],
			});
		}
	}
	const violations = json ? collectJsonViolations(results) : undefined;
	return { errorCount, warningCount, violations, displayViolations };
}

function collectJsonViolations(results: RuleResult[]): JsonViolation[] {
	return results.flatMap((r) =>
		readRuleResult(r)[1].map((v) => ({
			file: readRuleResult(r)[0],
			line: readNodeLocation(readFoundViolation(v)[1])[0],
			column: readNodeLocation(readFoundViolation(v)[1])[1],
			rule: readASTRule(readFoundViolation(v)[0])[0],
			message: readFoundViolation(v)[2],
			severity: readFoundViolation(v)[3],
			match: readFoundViolation(v)[4],
		})),
	);
}
