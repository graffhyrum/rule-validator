import type * as ts from "typescript";
import { isFileExcludedForRule, type RuleExcludes } from "../../support/config/config.ts";
import { type RelativePosixPath, toRelativePosix } from "../../support/paths/paths.ts";
import type { AnalyzerContext, NodeLocation } from "../../typescript/compiler.js";
import { getNodeLocation, getNodeText, traverseSourceFile } from "../../typescript/compiler.js";
import type { ASTRule, RuleContext, Severity } from "../registry/rule.js";
import { readASTRule, readRuleContext } from "../registry/rule.ts";
import { readAnalyzerContext } from "../../typescript/compiler.ts";

export interface RunRulesOptions {
	rules: ASTRule[];
	analyzer: AnalyzerContext;
	ruleExcludes?: RuleExcludes;
}

export interface RuleResult {
	file: RelativePosixPath;
	violations: FoundViolation[];
}

export interface FoundViolation {
	rule: ASTRule;
	location: NodeLocation;
	message: string;
	severity: Severity;
	code: string;
}

export function runRules(options: RunRulesOptions): RuleResult[] {
	const rules = options.rules;
	const ruleExcludes = options.ruleExcludes ?? {};
	const results: RuleResult[] = [];

	for (const [fileName, sourceFile] of readAnalyzerContext(options.analyzer)[0]) {
		const relFile = toRelativePosix(fileName);
		const activeRules = rules.filter(
			(rule) => !isFileExcludedForRule(relFile, readASTRule(rule)[0], ruleExcludes),
		);
		const violations = runRulesOnFile(activeRules, options.analyzer, sourceFile);
		if (violations.length > 0) {
			results.push({
				file: relFile,
				violations,
			});
		}
	}

	return results;
}

function runRulesOnFile(
	rules: ASTRule[],
	analyzer: AnalyzerContext,
	sourceFile: ts.SourceFile,
): FoundViolation[] {
	const violations: FoundViolation[] = [];
	const contexts = rules.map((rule) =>
		createRuleContext({ rule, analyzer, sourceFile, violations }),
	);

	traverseSourceFile(
		sourceFile,
		(node) => {
			for (const ctx of contexts) {
				readASTRule(readRuleContext(ctx)[0])[3](ctx, node);
			}
		},
		null,
	);

	return violations;
}

interface RuleContextOptions {
	rule: ASTRule;
	analyzer: AnalyzerContext;
	sourceFile: ts.SourceFile;
	violations: FoundViolation[];
}

function createRuleContext(opts: RuleContextOptions): RuleContext {
	return {
		rule: opts.rule,
		analyzer: opts.analyzer,
		sourceFile: opts.sourceFile,
		addViolation: (v: { node: ts.Node; message: string }) => {
			opts.violations.push({
				rule: opts.rule,
				location: getNodeLocation(opts.sourceFile, v.node),
				message: v.message,
				severity: readASTRule(opts.rule)[2],
				code: getNodeText(opts.sourceFile, v.node),
			});
		},
	};
}

export function readRuleResult<T>(value: T) {
	const view = value as {
		readonly file: T extends { file?: infer V } ? V : never;
		readonly violations: T extends { violations?: infer V } ? V : never;
	};
	return [view.file, view.violations] as [typeof view.file, typeof view.violations];
}
export function readFoundViolation<T>(value: T) {
	const view = value as {
		readonly rule: T extends { rule?: infer V } ? V : never;
		readonly location: T extends { location?: infer V } ? V : never;
		readonly message: T extends { message?: infer V } ? V : never;
		readonly severity: T extends { severity?: infer V } ? V : never;
		readonly code: T extends { code?: infer V } ? V : never;
	};
	return [view.rule, view.location, view.message, view.severity, view.code] as [
		typeof view.rule,
		typeof view.location,
		typeof view.message,
		typeof view.severity,
		typeof view.code,
	];
}
