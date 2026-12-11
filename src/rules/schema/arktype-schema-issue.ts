import * as ts from "typescript";
import {
	arkParts,
	readSchemaIssue,
	type ArkBindings,
	type SchemaIssue,
} from "./arktype-schema-data.ts";

export function schemaIssues(text: string): SchemaIssue[] {
	const issues: SchemaIssue[] = [];
	if (arkParts()[4].test(text)) {
		issues.push({ kind: "bare-instanceof" });
	}
	const order = keywordOrder(text);
	if (order !== undefined) {
		issues.push({ kind: "keyword-order", constraint: order.constraint, basis: order.basis });
	}
	return issues;
}

export function keywordOrder(text: string): { constraint: string; basis: string } | undefined {
	const constraint = firstConstraint(text);
	if (constraint === undefined) {
		return undefined;
	}
	const basis = basisAfter(text, constraint.index);
	if (basis === undefined) {
		return undefined;
	}
	return { constraint: constraint.name, basis };
}

export function firstConstraint(text: string): { name: string; index: number } | undefined {
	const first = [...text.matchAll(new RegExp(arkParts()[3].source, "g"))][0];
	const name = first?.[1];
	if (first?.index === undefined || name === undefined) {
		return undefined;
	}
	return { name, index: first.index };
}

export function basisAfter(text: string, index: number): string | undefined {
	for (const match of text.matchAll(new RegExp(arkParts()[2].source, "g"))) {
		const name = match[1];
		if (match.index !== undefined && match.index > index && name !== undefined) {
			return name;
		}
	}
	return undefined;
}

export function messageFor(issue: SchemaIssue): string {
	const kind = readSchemaIssue(issue)[0];
	switch (kind) {
		case "bare-instanceof":
			return arkParts()[5];
		case "keyword-order":
			return `ArkType keyword ${readSchemaIssue(issue)[1]} comes after ${readSchemaIssue(issue)[2]}. Put ${readSchemaIssue(issue)[1]} first.`;
		default: {
			const missed: never = kind;
			return missed;
		}
	}
}

export function ensureBindings(sourceFile: ts.SourceFile): ArkBindings {
	const cached = arkParts()[6].get(sourceFile);
	if (cached !== undefined) {
		return cached;
	}
	const bindings = collectBindings(sourceFile);
	arkParts()[6].set(sourceFile, bindings);
	return bindings;
}

export function collectBindings(sourceFile: ts.SourceFile): ArkBindings {
	const typeLocals = new Set<string>();
	const namespaceLocals = new Set<string>();
	for (const stmt of sourceFile.statements) {
		if (ts.isImportDeclaration(stmt)) {
			recordImport(stmt, typeLocals, namespaceLocals);
		}
	}
	return { typeLocals, namespaceLocals };
}

export function recordImport(
	stmt: ts.ImportDeclaration,
	typeLocals: Set<string>,
	namespaceLocals: Set<string>,
): void {
	if (!ts.isStringLiteral(stmt.moduleSpecifier) || stmt.moduleSpecifier.text !== arkParts()[0]) {
		return;
	}
	const clause = stmt.importClause;
	if (clause === undefined || clause.isTypeOnly || clause.namedBindings === undefined) {
		return;
	}
	if (ts.isNamespaceImport(clause.namedBindings)) {
		namespaceLocals.add(clause.namedBindings.name.text);
		return;
	}
	for (const spec of clause.namedBindings.elements) {
		recordNamedType(spec, typeLocals);
	}
}

export function recordNamedType(spec: ts.ImportSpecifier, typeLocals: Set<string>): void {
	if (spec.isTypeOnly) {
		return;
	}
	const imported = (spec.propertyName ?? spec.name).text;
	if (imported === arkParts()[1]) {
		typeLocals.add(spec.name.text);
	}
}
