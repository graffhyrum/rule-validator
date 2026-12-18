import type {
	AstNode,
	CallExpressionNode,
	IdentifierNode,
	ImportDeclarationNode,
	ImportSpecifierNode,
	LiteralNode,
	MemberExpressionNode,
	ObjectExpressionNode,
	ObjectPatternNode,
	PropertyNode,
	TSAsExpressionNode,
	TSExternalModuleReferenceNode,
	TSImportEqualsDeclarationNode,
	VariableDeclaratorNode,
} from "../oxlint-types.d.ts";
import { isNode, isStringLiteral } from "./guards.ts";
import { FS_MODULES, propertyName } from "./ast.ts";

type FsKind = "fs" | "fs-promises";

interface FsBindings {
	moduleLocals: Map<string, FsKind>;
	namedLocals: Map<string, string>;
	promisesAliases: Set<string>;
}

const REPLACEABLE_FS: ReadonlySet<string> = new Set([
	"readFile",
	"readFileSync",
	"writeFile",
	"writeFileSync",
	"existsSync",
	"unlink",
	"unlinkSync",
	"copyFile",
	"copyFileSync",
]);

export function createFsBindings() {
	return {
		moduleLocals: new Map<string, FsKind>(),
		namedLocals: new Map<string, string>(),
		promisesAliases: new Set<string>(),
	} satisfies FsBindings;
}

function moduleKind(specifier: string | undefined): FsKind | undefined {
	if (specifier === undefined || !FS_MODULES.has(specifier)) return undefined;
	return specifier.endsWith("promises") ? "fs-promises" : "fs";
}

function requireSpecifier(node: AstNode | undefined): string | undefined {
	if (!isNode<CallExpressionNode>(node, "CallExpression")) return undefined;
	if (!isNode<IdentifierNode>(node.callee, "Identifier") || node.callee.name !== "require")
		return undefined;
	const first = node.arguments[0];
	if (!isStringLiteral(first)) return undefined;
	return first.value;
}

function isRequireFs(node: AstNode | undefined): boolean {
	const spec = requireSpecifier(node);
	return spec !== undefined && FS_MODULES.has(spec);
}

function unwrapAs(node: AstNode | undefined): AstNode | undefined {
	let current = node;
	while (isNode<TSAsExpressionNode>(current, "TSAsExpression")) current = current.expression;
	return current;
}

function objectPropertyString(
	object: AstNode | undefined,
	wanted: string,
	lowercase = true,
): string | undefined {
	if (!isNode<ObjectExpressionNode>(object, "ObjectExpression")) return undefined;
	for (const prop of object.properties) {
		if (!isNode<PropertyNode>(prop, "Property")) continue;
		const keyNode = prop.key;
		const key = keyNode
			? isNode<IdentifierNode>(keyNode, "Identifier")
				? keyNode.name
				: isNode<LiteralNode>(keyNode, "Literal")
					? keyNode.value
					: undefined
			: undefined;
		if (key !== wanted) continue;
		const value = unwrapAs(prop.value);
		if (isStringLiteral(value)) return lowercase ? value.value.toLowerCase() : value.value;
	}
	return undefined;
}

function encodingOf(call: CallExpressionNode): string | undefined {
	const second = call.arguments[1];
	if (!second) return undefined;
	if (isStringLiteral(second)) return second.value.toLowerCase();
	return objectPropertyString(second, "encoding");
}

function recordObjectPattern(bindings: FsBindings, pattern: AstNode, kind: FsKind): void {
	if (!isNode<ObjectPatternNode>(pattern, "ObjectPattern")) return;
	for (const prop of pattern.properties) {
		if (!isNode<PropertyNode>(prop, "Property")) continue;
		const exported = prop.key
			? isNode<IdentifierNode>(prop.key, "Identifier")
				? prop.key.name
				: isNode<LiteralNode>(prop.key, "Literal")
					? prop.key.value
					: undefined
			: undefined;
		const value = prop.value;
		const local = value && isNode<IdentifierNode>(value, "Identifier") ? value.name : undefined;
		if (exported === undefined || typeof local !== "string") continue;
		if (exported === "default") {
			bindings.moduleLocals.set(local, kind);
		} else if (exported === "promises" && kind === "fs") {
			bindings.promisesAliases.add(local);
			bindings.moduleLocals.set(local, "fs-promises");
		} else if (typeof exported === "string" && REPLACEABLE_FS.has(exported)) {
			bindings.namedLocals.set(local, exported);
		}
	}
}

export function isImportSpecifierNode(node: AstNode | undefined): node is ImportSpecifierNode {
	return (
		node?.type === "ImportSpecifier" ||
		node?.type === "ImportDefaultSpecifier" ||
		node?.type === "ImportNamespaceSpecifier"
	);
}

export function recordFsImport(bindings: FsBindings, stmt: AstNode): void {
	if (isNode<ImportDeclarationNode>(stmt, "ImportDeclaration")) {
		if (!isStringLiteral(stmt.source)) return;
		const kind = moduleKind(stmt.source.value);
		if (!kind || stmt.importKind === "type") return;
		for (const spec of stmt.specifiers) {
			if (!isImportSpecifierNode(spec)) continue;
			const local = spec.local.name;
			if (spec.type === "ImportDefaultSpecifier" || spec.type === "ImportNamespaceSpecifier") {
				bindings.moduleLocals.set(local, kind);
				continue;
			}
			if (spec.type !== "ImportSpecifier" || spec.importKind === "type") continue;
			const imported = spec.imported;
			const exported = imported
				? isNode<IdentifierNode>(imported, "Identifier")
					? imported.name
					: isNode<LiteralNode>(imported, "Literal")
						? imported.value
						: undefined
				: undefined;
			if (exported === "promises" && kind === "fs") {
				bindings.promisesAliases.add(local);
				bindings.moduleLocals.set(local, "fs-promises");
			} else if (typeof exported === "string" && REPLACEABLE_FS.has(exported)) {
				bindings.namedLocals.set(local, exported);
			}
		}
		return;
	}
	if (
		isNode<TSImportEqualsDeclarationNode>(stmt, "TSImportEqualsDeclaration") &&
		isNode<TSExternalModuleReferenceNode>(stmt.moduleReference, "TSExternalModuleReference")
	) {
		const expression = stmt.moduleReference.expression;
		if (isStringLiteral(expression)) {
			const kind = moduleKind(expression.value);
			if (kind) bindings.moduleLocals.set(stmt.id.name, kind);
		}
	}
}

export function recordFsDeclarator(bindings: FsBindings, declarator: AstNode): void {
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

export function shouldSkipFsCall(symbol: string, call: CallExpressionNode): boolean {
	if (symbol === "writeFile" || symbol === "writeFileSync") {
		for (const arg of call.arguments) {
			const flag = objectPropertyString(arg, "flag", false);
			if (flag !== undefined && (/^a/.test(flag) || flag.includes("x"))) return true;
		}
		return false;
	}
	if (symbol === "copyFile" || symbol === "copyFileSync") {
		return call.arguments.length > 2;
	}
	if (symbol === "readFile" || symbol === "readFileSync") {
		const encoding = encodingOf(call);
		return encoding === "base64" || encoding === "hex";
	}
	return false;
}

export function fsMessage(symbol: string, call: CallExpressionNode): string {
	if (symbol === "readFile" || symbol === "readFileSync") {
		const encoding = encodingOf(call);
		if (encoding === "utf8" || encoding === "utf-8") {
			return `Prefer Bun.file(path).text() over ${symbol} for UTF-8 reads.`;
		}
		return `Prefer Bun.file(path).bytes() over ${symbol}.`;
	}
	return `Prefer Bun over ${symbol}.`;
}

export function resolveFsCall(call: CallExpressionNode, bindings: FsBindings): string | undefined {
	const callee = call.callee;
	if (isNode<IdentifierNode>(callee, "Identifier")) return bindings.namedLocals.get(callee.name);
	if (!isNode<MemberExpressionNode>(callee, "MemberExpression")) return undefined;
	const symbol = propertyName(callee);
	if (!symbol || !REPLACEABLE_FS.has(symbol)) return undefined;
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
