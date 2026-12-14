import * as ts from "typescript";
import { createViolation, type ASTRule, type RuleContext } from "../registry/rule.js";
import { readRuleContext } from "../registry/rule.ts";
import { arkParts, readArkBindings, type ArkBindings } from "./arktype-schema-data.ts";
import { ensureBindings, messageFor, schemaIssues } from "./arktype-schema-issue.ts";

export const arktypeSchemaStringsRule: ASTRule = {
	name: "arktype-schema-strings",
	description:
		"ArkType schema strings use a built-in name or type.instanceOf, and put format keywords before min, max, and pattern.",
	severity: "error",
	visit(context: RuleContext, node: ts.Node): void {
		if (!ts.isCallExpression(node)) {
			return;
		}
		reportArkCall(context, node);
	},
};

function reportArkCall(context: RuleContext, call: ts.CallExpression): void {
	const bindings = ensureBindings(readRuleContext(context)[1]);
	if (!isArkTypeCall(call, bindings)) {
		return;
	}
	for (const schema of schemaStrings(call)) {
		for (const issue of schemaIssues(schema.text)) {
			createViolation(context, schema, messageFor(issue));
		}
	}
}

function isArkTypeCall(call: ts.CallExpression, bindings: ArkBindings): boolean {
	const expr = call.expression;
	if (ts.isIdentifier(expr)) {
		return isImportedTypeCall(expr, readArkBindings(bindings)[0]);
	}
	if (ts.isPropertyAccessExpression(expr)) {
		return isNamespaceTypeCall(expr, readArkBindings(bindings)[1]);
	}
	return false;
}

function isImportedTypeCall(name: ts.Identifier, imported: ReadonlySet<string>): boolean {
	if (!imported.has(name.text)) {
		return false;
	}
	const binding = nearestBinding(name);
	return binding !== undefined && isValueTypeImport(binding);
}

function isNamespaceTypeCall(
	expr: ts.PropertyAccessExpression,
	namespaces: ReadonlySet<string>,
): boolean {
	if (expr.name.text !== arkParts()[1] || !ts.isIdentifier(expr.expression)) {
		return false;
	}
	if (!namespaces.has(expr.expression.text)) {
		return false;
	}
	const binding = nearestBinding(expr.expression);
	return binding !== undefined && ts.isNamespaceImport(binding);
}

function nearestBinding(id: ts.Identifier): ts.Node | undefined {
	let scope: ts.Node | undefined = id.parent;
	while (scope !== undefined) {
		const found = bindingDeclaredBy(scope, id);
		if (found !== undefined) {
			return found;
		}
		scope = scope.parent;
	}
	return undefined;
}

function bindingDeclaredBy(scope: ts.Node, id: ts.Identifier): ts.Node | undefined {
	const statements = statementsOf(scope);
	if (statements !== undefined) {
		return bindingInStatements(statements, id);
	}
	if (isFunctionScope(scope)) {
		return bindingInFunction(scope, id);
	}
	return undefined;
}

function statementsOf(scope: ts.Node): readonly ts.Statement[] | undefined {
	if (ts.isSourceFile(scope) || ts.isBlock(scope) || ts.isModuleBlock(scope)) {
		return scope.statements;
	}
	return undefined;
}

function bindingInStatements(
	statements: readonly ts.Statement[],
	id: ts.Identifier,
): ts.Node | undefined {
	let importBinding: ts.Node | undefined;
	for (const stmt of statements) {
		const found = bindingInStatement(stmt, id);
		if (found === undefined) {
			continue;
		}
		if (ts.isImportSpecifier(found) || ts.isNamespaceImport(found)) {
			importBinding ??= found;
			continue;
		}
		return found;
	}
	return importBinding;
}

function bindingInStatement(stmt: ts.Statement, id: ts.Identifier): ts.Node | undefined {
	if (ts.isImportDeclaration(stmt)) {
		return importBinding(stmt, id.text);
	}
	if (ts.isFunctionDeclaration(stmt) && stmt.name?.text === id.text) {
		return stmt.name;
	}
	if (!ts.isVariableStatement(stmt)) {
		return undefined;
	}
	for (const decl of stmt.declarationList.declarations) {
		if (!bindsName(decl.name, id.text)) {
			continue;
		}
		if (decl.initializer !== undefined && isInside(id, decl.initializer)) {
			continue;
		}
		return decl;
	}
	return undefined;
}

function importBinding(stmt: ts.ImportDeclaration, name: string): ts.Node | undefined {
	const clause = stmt.importClause;
	if (clause?.namedBindings === undefined) {
		return undefined;
	}
	if (ts.isNamespaceImport(clause.namedBindings)) {
		return clause.namedBindings.name.text === name ? clause.namedBindings : undefined;
	}
	for (const spec of clause.namedBindings.elements) {
		if (spec.name.text === name) {
			return spec;
		}
	}
	return undefined;
}

function bindingInFunction(fn: ts.FunctionLikeDeclaration, id: ts.Identifier): ts.Node | undefined {
	for (const param of fn.parameters) {
		if (!bindsName(param.name, id.text)) {
			continue;
		}
		if (param.initializer !== undefined && isInside(id, param.initializer)) {
			continue;
		}
		return param;
	}
	if ((ts.isFunctionDeclaration(fn) || ts.isFunctionExpression(fn)) && fn.name?.text === id.text) {
		return fn.name;
	}
	return undefined;
}

function isFunctionScope(node: ts.Node): node is ts.FunctionLikeDeclaration {
	return (
		ts.isFunctionDeclaration(node) ||
		ts.isFunctionExpression(node) ||
		ts.isArrowFunction(node) ||
		ts.isMethodDeclaration(node) ||
		ts.isConstructorDeclaration(node) ||
		ts.isGetAccessor(node) ||
		ts.isSetAccessor(node)
	);
}

function bindsName(name: ts.BindingName, text: string): boolean {
	return ts.isIdentifier(name) && name.text === text;
}

function isInside(node: ts.Node, ancestor: ts.Node): boolean {
	let current: ts.Node | undefined = node;
	while (current !== undefined) {
		if (current === ancestor) {
			return true;
		}
		current = current.parent;
	}
	return false;
}

function isValueTypeImport(node: ts.Node): boolean {
	if (!ts.isImportSpecifier(node) || node.isTypeOnly) {
		return false;
	}
	return (node.propertyName ?? node.name).text === arkParts()[1];
}

function schemaStrings(call: ts.CallExpression): ts.StringLiteralLike[] {
	const found: ts.StringLiteralLike[] = [];
	for (const arg of call.arguments) {
		collectSchemaStrings(arg, found);
	}
	return found;
}

function collectSchemaStrings(node: ts.Node, found: ts.StringLiteralLike[]): void {
	if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) {
		found.push(node);
		return;
	}
	if (skipSchemaChild(node)) {
		return;
	}
	ts.forEachChild(node, (child) => {
		collectSchemaStrings(child, found);
	});
}

function skipSchemaChild(node: ts.Node): boolean {
	return ts.isCallExpression(node) || ts.isArrowFunction(node) || ts.isFunctionExpression(node);
}
