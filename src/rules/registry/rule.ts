import type * as ts from "typescript";
import type { AnalyzerContext } from "../../typescript/compiler.js";

export type Severity = "error" | "warning";

export interface RuleViolation {
	rule: ASTRule;
	node: ts.Node;
	message: string;
	severity: Severity;
}

export interface RuleContext {
	rule: ASTRule;
	analyzer: AnalyzerContext;
	sourceFile: ts.SourceFile;
	addViolation: (violation: Omit<RuleViolation, "rule" | "severity">) => void;
}

export interface ASTRule {
	name: string;
	description: string;
	severity: Severity;
	visit: (context: RuleContext, node: ts.Node) => void;
}

export function createViolation(context: RuleContext, node: ts.Node, message: string): void {
	context.addViolation({
		node,
		message,
	});
}

export function readRuleContext<T>(value: T) {
	const view = value as {
		readonly rule: T extends { rule?: infer V } ? V : never;
		readonly sourceFile: T extends { sourceFile?: infer V } ? V : never;
	};
	return [view.rule, view.sourceFile] as [typeof view.rule, typeof view.sourceFile];
}
export function readASTRule<T>(value: T) {
	const view = value as {
		readonly name: T extends { name?: infer V } ? V : never;
		readonly description: T extends { description?: infer V } ? V : never;
		readonly severity: T extends { severity?: infer V } ? V : never;
		readonly visit: T extends { visit?: infer V } ? V : never;
	};
	return [view.name, view.description, view.severity, view.visit] as [
		typeof view.name,
		typeof view.description,
		typeof view.severity,
		typeof view.visit,
	];
}
