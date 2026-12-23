import type {
	AstNode,
	CallExpressionNode,
	IdentifierNode,
	ImportDeclarationNode,
	ImportSpecifierNode,
	MemberExpressionNode,
	ObjectExpressionNode,
	ObjectPatternNode,
	ProgramNode,
	PropertyNode,
	RuleContext,
	TSAsExpressionNode,
	TSExternalModuleReferenceNode,
	TSImportEqualsDeclarationNode,
	VariableDeclaratorNode,
	Visitor,
} from "../oxlint-types.d.ts";
import { exportedName, FS_MODULES, propertyName } from "./ast.ts";
import { isImportSpecifierNode, isNode, isStringLiteral } from "./guards.ts";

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
			context.report({ node, message: fsMessage(symbol, node) });
		},
	};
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

function resolveFsCall(call: CallExpressionNode, bindings: FsBindings): string | undefined {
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

function shouldSkipFsCall(symbol: string, call: CallExpressionNode): boolean {
	if (symbol === "writeFile" || symbol === "writeFileSync") {
		for (const arg of call.arguments) {
			const flag = objectPropertyString(arg, "flag", false);
			if (flag !== undefined && (flag.startsWith("a") || flag.includes("x"))) return true;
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

function fsMessage(symbol: string, call: CallExpressionNode): string {
	if (symbol === "readFile" || symbol === "readFileSync") {
		const encoding = encodingOf(call);
		if (encoding === "utf8" || encoding === "utf-8") {
			return `Prefer Bun.file(path).text() over ${symbol} for UTF-8 reads.`;
		}
		return `Prefer Bun.file(path).bytes() over ${symbol}.`;
	}
	return `Prefer Bun over ${symbol}.`;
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

function encodingOf(call: CallExpressionNode): string | undefined {
	const second = call.arguments[1];
	if (!second) return undefined;
	if (isStringLiteral(second)) return second.value.toLowerCase();
	return objectPropertyString(second, "encoding");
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
	} else if (typeof exported === "string" && REPLACEABLE_FS.has(exported)) {
		bindings.namedLocals.set(local, exported);
	}
}

function objectPropertyString(
	object: AstNode | undefined,
	wanted: string,
	lowercase = true,
): string | undefined {
	if (!isNode<ObjectExpressionNode>(object, "ObjectExpression")) return undefined;
	for (const prop of object.properties) {
		if (!isNode<PropertyNode>(prop, "Property")) continue;
		const key = exportedName(prop.key);
		if (key !== wanted) continue;
		const value = unwrapAs(prop.value);
		if (isStringLiteral(value)) return lowercase ? value.value.toLowerCase() : value.value;
	}
	return undefined;
}

function requireSpecifier(node: AstNode | undefined): string | undefined {
	if (!isNode<CallExpressionNode>(node, "CallExpression")) return undefined;
	if (!isNode<IdentifierNode>(node.callee, "Identifier") || node.callee.name !== "require")
		return undefined;
	const first = node.arguments[0];
	if (!isStringLiteral(first)) return undefined;
	return first.value;
}

function unwrapAs(node: AstNode | undefined): AstNode | undefined {
	let current = node;
	while (isNode<TSAsExpressionNode>(current, "TSAsExpression")) current = current.expression;
	return current;
}
