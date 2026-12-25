import type {
	AstEdit,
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
	TSExternalModuleReferenceNode,
	TSImportEqualsDeclarationNode,
	VariableDeclaratorNode,
	Visitor,
} from "../oxlint-types.d.ts";
import {
	asyncInsertionOffset,
	exportedName,
	hasPromiseCombinatorAncestor,
	nearestFunction,
	needsParensForAwait,
	promiseReturnTypeEdit,
	syncContractSkip,
} from "./ast.ts";
import { isAstNode, isImportSpecifierNode, isNode, isStringLiteral } from "./guards.ts";
import { fsMessage, fsReplacement, hasFsTrigger, shouldSkipFsCall } from "./fs-triggers.ts";
import { shouldSkipFsFile } from "../rules/fs-file.ts";

export { fsMessage, shouldSkipFsCall };

type FsKind = "fs" | "fs-promises";

interface FsBindings {
	moduleLocals: Map<string, FsKind>;
	namedLocals: Map<string, string>;
	promisesAliases: Set<string>;
}

interface FixState {
	readonly source: RuleContext["sourceCode"];
	readonly converted: Set<number>;
}

const FS_MODULES: ReadonlySet<string> = new Set([
	"fs",
	"node:fs",
	"fs/promises",
	"node:fs/promises",
]);

export function createFsVisitors(context: RuleContext): Visitor {
	const bindings: FsBindings = {
		moduleLocals: new Map<string, FsKind>(),
		namedLocals: new Map<string, string>(),
		promisesAliases: new Set<string>(),
	};
	const fixState: FixState = { source: context.sourceCode, converted: new Set<number>() };
	let skipFile = false;
	let skipContract: (ancestors: readonly unknown[]) => boolean = () => false;
	return {
		Program(node) {
			if (!isNode<ProgramNode>(node, "Program")) return;
			skipFile = shouldSkipFsFile(context.sourceCode.getText(), context.filename);
			skipContract = skipFile ? skipContract : syncContractSkip(node);
			for (const stmt of node.body) recordFsImport(bindings, stmt);
		},
		VariableDeclarator(node) {
			recordFsDeclarator(bindings, node);
		},
		CallExpression(node) {
			if (!isNode<CallExpressionNode>(node, "CallExpression")) return;
			if (skipFile) return;
			const symbol = resolveFsCall(node, bindings);
			if (
				!symbol ||
				shouldSkipFsCall(symbol, {
					arguments: node.arguments,
					scope: context.sourceCode.getScope(node),
				})
			)
				return;
			if (skipContract(context.sourceCode.getAncestors(node))) return;
			const edits = fsFix(symbol, node, fixState);
			context.report({
				node,
				message: fsMessage(symbol, node),
				fix: edits
					? (fixer) => edits.map((edit) => fixer.replaceTextRange(edit.range, edit.text))
					: undefined,
			});
		},
	};
}

function fsFix(
	symbol: string,
	call: CallExpressionNode,
	state: FixState,
): readonly AstEdit[] | undefined {
	if (call.optional) return undefined;
	const replacement = fsReplacement(symbol, {
		arguments: call.arguments,
		text: (node) => state.source.getText(node),
	});
	if (replacement === undefined) return undefined;
	const ancestors = state.source.getAncestors(call);
	const last = ancestors.at(-1);
	const parent = isAstNode(last) ? last : undefined;
	if (parent?.type === "ChainExpression") return undefined;
	const callEdit = (text: string): AstEdit => ({ range: [...call.range], text });
	if (parent?.type === "AwaitExpression" && parent.argument === call)
		return [callEdit(replacement)];
	if (hasPromiseCombinatorAncestor(ancestors)) return undefined;
	const target = nearestFunction(ancestors);
	if (!target) return undefined;
	const signatureEdits =
		"async" in target.fn && target.fn.async === true
			? []
			: convertFunction(target.fn, target.parent, state);
	if (!signatureEdits) return undefined;
	const awaited = `await ${replacement}`;
	return [
		callEdit(needsParensForAwait(parent, call) ? `(${awaited})` : awaited),
		...signatureEdits,
	];
}

function convertFunction(
	fn: AstNode,
	parent: AstNode | undefined,
	state: FixState,
): readonly AstEdit[] | undefined {
	if ("generator" in fn && fn.generator === true) return undefined;
	const offset = asyncInsertionOffset(fn, parent);
	if (offset === undefined) return undefined;
	const returnType = "returnType" in fn ? fn.returnType : undefined;
	const promiseEdit = promiseReturnTypeEdit(returnType, state.source);
	if (promiseEdit === "skip") return undefined;
	if (state.converted.has(offset)) return [];
	state.converted.add(offset);
	const insert: AstEdit = { range: [offset, offset], text: "async " };
	return promiseEdit ? [insert, promiseEdit] : [insert];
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
		memberName(init) === "promises" &&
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
	const symbol = memberName(callee);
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
		memberName(object) === "promises"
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

function memberName(node: AstNode | undefined): string | undefined {
	if (!isNode<MemberExpressionNode>(node, "MemberExpression") || node.computed) return undefined;
	return isNode<IdentifierNode>(node.property, "Identifier") ? node.property.name : undefined;
}

function requireSpecifier(node: AstNode | undefined): string | undefined {
	if (!isNode<CallExpressionNode>(node, "CallExpression")) return undefined;
	if (!isNode<IdentifierNode>(node.callee, "Identifier") || node.callee.name !== "require")
		return undefined;
	const first = node.arguments[0];
	if (!isStringLiteral(first)) return undefined;
	return first.value;
}
