import type {
	AstNode,
	CallExpressionNode,
	IdentifierNode,
	ImportDeclarationNode,
	ImportSpecifierNode,
	MemberExpressionNode,
	ObjectPatternNode,
	ProgramNode,
	PropertyNode,
	RuleContext,
	SourceCode,
	TSExternalModuleReferenceNode,
	TSImportEqualsDeclarationNode,
	VariableDeclaratorNode,
	Visitor,
} from "../oxlint-types.d.ts";
import { exportedName, FS_MODULES, propertyName } from "./ast.ts";
import { isAstNode, isImportSpecifierNode, isNode, isStringLiteral } from "./guards.ts";
import { fsMessage, fsReplacement, hasFsTrigger, shouldSkipFsCall } from "./fs-triggers.ts";

export { fsMessage, shouldSkipFsCall };

type FsKind = "fs" | "fs-promises";

interface FsBindings {
	moduleLocals: Map<string, FsKind>;
	namedLocals: Map<string, string>;
	promisesAliases: Set<string>;
}

export function createFsVisitors(context: RuleContext): Visitor {
	const bindings: FsBindings = {
		moduleLocals: new Map<string, FsKind>(),
		namedLocals: new Map<string, string>(),
		promisesAliases: new Set<string>(),
	};
	return {
		Program(node) {
			if (!isNode<ProgramNode>(node, "Program")) return;
			for (const stmt of node.body) recordFsImport(bindings, stmt);
		},
		VariableDeclarator(node) {
			recordFsDeclarator(bindings, node);
		},
		CallExpression(node) {
			if (!isNode<CallExpressionNode>(node, "CallExpression")) return;
			const symbol = resolveFsCall(node, bindings);
			if (!symbol || shouldSkipFsCall(symbol, node)) return;
			const fix = fsFix(symbol, node, context.sourceCode);
			context.report({
				node,
				message: fsMessage(symbol, node),
				fix: fix === undefined ? undefined : (fixer) => fixer.replaceTextRange(node.range, fix),
			});
		},
	};
}

const FUNCTION_TYPES: ReadonlySet<string> = new Set([
	"FunctionDeclaration",
	"FunctionExpression",
	"ArrowFunctionExpression",
]);

const TIGHTER_PARENT_TYPES: ReadonlySet<string> = new Set([
	"MemberExpression",
	"CallExpression",
	"NewExpression",
	"TaggedTemplateExpression",
	"TSNonNullExpression",
]);

const PROMISE_COMBINATORS: ReadonlySet<string> = new Set(["all", "allSettled", "any", "race"]);

function fsFix(symbol: string, call: CallExpressionNode, source: SourceCode): string | undefined {
	if (call.optional) return undefined;
	const replacement = fsReplacement(symbol, {
		arguments: call.arguments,
		text: (node) => source.getText(node),
	});
	if (replacement === undefined) return undefined;
	const ancestors = source.getAncestors(call);
	const lastAncestor = ancestors.at(-1);
	const parent = isAstNode(lastAncestor) ? lastAncestor : undefined;
	if (parent?.type === "ChainExpression") return undefined;
	if (parent?.type === "AwaitExpression" && parent.argument === call) return replacement;
	if (!isAsyncContext(ancestors) || isConcurrentContext(ancestors)) return undefined;
	const awaited = `await ${replacement}`;
	return needsParens(parent, call) ? `(${awaited})` : awaited;
}

function isAsyncContext(ancestors: readonly unknown[]): boolean {
	for (let i = ancestors.length - 1; i >= 0; i -= 1) {
		const ancestor = ancestors[i];
		if (!isAstNode(ancestor) || !FUNCTION_TYPES.has(ancestor.type)) continue;
		return "async" in ancestor && ancestor.async === true;
	}
	return false;
}

function isConcurrentContext(ancestors: readonly unknown[]): boolean {
	for (let i = ancestors.length - 1; i >= 0; i -= 1) {
		const ancestor = ancestors[i];
		if (!isAstNode(ancestor)) continue;
		if (FUNCTION_TYPES.has(ancestor.type)) return false;
		if (!isNode<CallExpressionNode>(ancestor, "CallExpression")) continue;
		if (isPromiseCombinator(ancestor)) return true;
	}
	return false;
}

function isPromiseCombinator(call: CallExpressionNode): boolean {
	const callee = call.callee;
	if (!isNode<MemberExpressionNode>(callee, "MemberExpression")) return false;
	const method = propertyName(callee);
	if (method === undefined || !PROMISE_COMBINATORS.has(method)) return false;
	return isNode<IdentifierNode>(callee.object, "Identifier") && callee.object.name === "Promise";
}

function needsParens(parent: AstNode | undefined, call: AstNode): boolean {
	if (!parent || !TIGHTER_PARENT_TYPES.has(parent.type)) return false;
	if (parent.type === "CallExpression" || parent.type === "NewExpression") {
		return parent.callee === call;
	}
	if (parent.type === "MemberExpression") return parent.object === call;
	if (parent.type === "TaggedTemplateExpression") return "tag" in parent && parent.tag === call;
	return "expression" in parent && parent.expression === call;
}

function recordFsImport(bindings: FsBindings, stmt: AstNode): void {
	if (isNode<ImportDeclarationNode>(stmt, "ImportDeclaration")) {
		recordImportDeclaration(bindings, stmt);
		return;
	}
	if (
		isNode<TSImportEqualsDeclarationNode>(stmt, "TSImportEqualsDeclaration") &&
		isNode<TSExternalModuleReferenceNode>(stmt.moduleReference, "TSExternalModuleReference")
	) {
		recordImportEquals(bindings, stmt.id.name, stmt.moduleReference);
	}
}

function recordImportDeclaration(bindings: FsBindings, stmt: ImportDeclarationNode): void {
	if (!isStringLiteral(stmt.source)) return;
	const kind = moduleKind(stmt.source.value);
	if (!kind || stmt.importKind === "type") return;
	for (const spec of stmt.specifiers) recordFsSpecifier(bindings, spec, kind);
}

function recordImportEquals(
	bindings: FsBindings,
	local: string,
	moduleReference: TSExternalModuleReferenceNode,
): void {
	if (!isStringLiteral(moduleReference.expression)) return;
	const kind = moduleKind(moduleReference.expression.value);
	if (kind) bindings.moduleLocals.set(local, kind);
}

function recordFsDeclarator(bindings: FsBindings, declarator: AstNode): void {
	if (!isNode<VariableDeclaratorNode>(declarator, "VariableDeclarator")) return;
	const init = declarator.init;
	if (!init) return;
	if (isRequireFs(init)) {
		const kind = moduleKind(requireSpecifier(init));
		if (kind === undefined) return;
		if (isNode<IdentifierNode>(declarator.id, "Identifier")) {
			bindings.moduleLocals.set(declarator.id.name, kind);
		} else {
			recordObjectPattern(bindings, declarator.id, kind);
		}
		return;
	}
	if (
		isNode<MemberExpressionNode>(init, "MemberExpression") &&
		propertyName(init) === "promises" &&
		isRequireFs(init.object)
	) {
		if (isNode<IdentifierNode>(declarator.id, "Identifier")) {
			bindings.promisesAliases.add(declarator.id.name);
			bindings.moduleLocals.set(declarator.id.name, "fs-promises");
		}
	}
}

export function resolveFsCall(call: CallExpressionNode, bindings: FsBindings): string | undefined {
	const callee = call.callee;
	if (isNode<IdentifierNode>(callee, "Identifier")) return bindings.namedLocals.get(callee.name);
	if (!isNode<MemberExpressionNode>(callee, "MemberExpression")) return undefined;
	const symbol = propertyName(callee);
	if (!symbol || !hasFsTrigger(symbol)) return undefined;
	const object = callee.object;
	if (isRequireFs(object)) return symbol;
	if (isNode<IdentifierNode>(object, "Identifier")) {
		if (bindings.moduleLocals.has(object.name) || bindings.promisesAliases.has(object.name)) {
			return symbol;
		}
		return undefined;
	}
	if (
		isNode<MemberExpressionNode>(object, "MemberExpression") &&
		propertyName(object) === "promises"
	) {
		const root = object.object;
		if (isNode<IdentifierNode>(root, "Identifier") && bindings.moduleLocals.get(root.name) === "fs")
			return symbol;
		if (isRequireFs(root)) return symbol;
	}
	return undefined;
}

function recordFsSpecifier(bindings: FsBindings, spec: ImportSpecifierNode, kind: FsKind): void {
	if (!isImportSpecifierNode(spec)) return;
	const local = spec.local.name;
	if (spec.type === "ImportDefaultSpecifier" || spec.type === "ImportNamespaceSpecifier") {
		bindings.moduleLocals.set(local, kind);
		return;
	}
	if (spec.type !== "ImportSpecifier" || spec.importKind === "type") return;
	recordExportedBinding(bindings, local, exportedName(spec.imported), kind);
}

function recordObjectPattern(bindings: FsBindings, pattern: AstNode, kind: FsKind): void {
	if (!isNode<ObjectPatternNode>(pattern, "ObjectPattern")) return;
	for (const prop of pattern.properties) {
		if (!isNode<PropertyNode>(prop, "Property")) continue;
		const exported = exportedName(prop.key);
		const value = prop.value;
		const local = value && isNode<IdentifierNode>(value, "Identifier") ? value.name : undefined;
		if (exported === undefined || typeof local !== "string") continue;
		if (exported === "default") {
			bindings.moduleLocals.set(local, kind);
		} else {
			recordExportedBinding(bindings, local, exported, kind);
		}
	}
}

function isRequireFs(node: AstNode | undefined): boolean {
	const spec = requireSpecifier(node);
	return spec !== undefined && FS_MODULES.has(spec);
}

function moduleKind(specifier: string | undefined): FsKind | undefined {
	if (specifier === undefined || !FS_MODULES.has(specifier)) return undefined;
	return specifier.endsWith("promises") ? "fs-promises" : "fs";
}

function recordExportedBinding(
	bindings: FsBindings,
	local: string,
	exported: string | undefined,
	kind: FsKind,
): void {
	if (exported === "promises" && kind === "fs") {
		bindings.promisesAliases.add(local);
		bindings.moduleLocals.set(local, "fs-promises");
	} else if (typeof exported === "string" && hasFsTrigger(exported)) {
		bindings.namedLocals.set(local, exported);
	}
}

function requireSpecifier(node: AstNode | undefined): string | undefined {
	if (!isNode<CallExpressionNode>(node, "CallExpression")) return undefined;
	if (!isNode<IdentifierNode>(node.callee, "Identifier") || node.callee.name !== "require")
		return undefined;
	const first = node.arguments[0];
	if (!isStringLiteral(first)) return undefined;
	return first.value;
}
