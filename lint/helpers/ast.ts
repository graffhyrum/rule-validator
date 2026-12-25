import type {
	AstEdit,
	AstNode,
	CallExpressionNode,
	IdentifierNode,
	LiteralNode,
	MemberExpressionNode,
	ProgramNode,
	Scope,
	SourceCode,
	UnaryExpressionNode,
	Variable,
} from "../oxlint-types.d.ts";
import { isAstNode, isNode } from "./guards.ts";

const SKIP_FUNCTION_TYPES: ReadonlySet<string> = new Set([
	"FunctionDeclaration",
	"FunctionExpression",
	"ArrowFunctionExpression",
]);
const NON_CHILD_KEYS: ReadonlySet<string> = new Set([
	"parent",
	"loc",
	"range",
	"start",
	"end",
	"tokens",
	"comments",
]);

export function propertyName(node: AstNode | undefined): string | undefined {
	if (!isNode<MemberExpressionNode>(node, "MemberExpression") || node.computed) return undefined;
	return isNode<IdentifierNode>(node.property, "Identifier") ? node.property.name : undefined;
}

export function exportedName(node: AstNode | undefined): string | undefined {
	if (isNode<IdentifierNode>(node, "Identifier")) return node.name;
	if (isNode<LiteralNode>(node, "Literal") && typeof node.value === "string") return node.value;
	return undefined;
}

export function findVariable(scope: Scope | undefined, name: string): Variable | undefined {
	let current: Scope | null | undefined = scope;
	while (current) {
		const found = current.set.get(name);
		if (found) return found;
		current = current.upper;
	}
	return undefined;
}

export function hasImportDef(
	variable: Variable | undefined,
	nodeTypes: ReadonlySet<string>,
): boolean {
	return Boolean(
		variable?.defs.some(
			(def) =>
				def.type === "ImportBinding" && def.node !== undefined && nodeTypes.has(def.node.type),
		),
	);
}

export function isExpectCall(node: AstNode | undefined): node is CallExpressionNode {
	return (
		isNode<CallExpressionNode>(node, "CallExpression") &&
		isNode<IdentifierNode>(node.callee, "Identifier") &&
		node.callee.name === "expect"
	);
}

export function isTypeofUnary(node: AstNode | undefined): boolean {
	return isNode<UnaryExpressionNode>(node, "UnaryExpression") && node.operator === "typeof";
}

const INSTANCE_MEMBER_TYPES: ReadonlySet<string> = new Set([
	"MethodDefinition",
	"PropertyDefinition",
	"AccessorProperty",
	"TSAbstractMethodDefinition",
	"TSAbstractPropertyDefinition",
]);

export function isInstanceMember(member: AstNode | undefined): boolean {
	if (!member) return false;
	if ("static" in member && member.static === true) return false;
	return INSTANCE_MEMBER_TYPES.has(member.type);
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
const ARRAY_CALLBACK_METHODS: ReadonlySet<string> = new Set([
	"every",
	"filter",
	"find",
	"findIndex",
	"findLast",
	"findLastIndex",
	"flatMap",
	"forEach",
	"map",
	"reduce",
	"reduceRight",
	"some",
	"from",
]);

export function nearestFunction(
	ancestors: readonly unknown[],
): { readonly fn: AstNode; readonly parent: AstNode | undefined } | undefined {
	for (let i = ancestors.length - 1; i >= 0; i -= 1) {
		const node = ancestors[i];
		if (!isAstNode(node) || !FUNCTION_TYPES.has(node.type)) continue;
		const before = ancestors[i - 1];
		return { fn: node, parent: isAstNode(before) ? before : undefined };
	}
	return undefined;
}

export function asyncInsertionOffset(fn: AstNode, parent: AstNode | undefined): number | undefined {
	if (
		(fn.type === "ArrowFunctionExpression" || fn.type === "FunctionExpression") &&
		parent?.type === "CallExpression"
	)
		return undefined;
	if (fn.type === "FunctionExpression" && parent) {
		if (parent.type === "AccessorProperty") return undefined;
		if (parent.type === "MethodDefinition" || parent.type === "Property") {
			const kind = "kind" in parent ? parent.kind : undefined;
			if (kind !== (parent.type === "MethodDefinition" ? "method" : "init")) return undefined;
			return "key" in parent && isAstNode(parent.key) ? parent.key.range[0] : undefined;
		}
	}
	return fn.range[0];
}

export function promiseReturnTypeEdit(
	annotation: unknown,
	source: SourceCode,
): AstEdit | "skip" | undefined {
	if (!isAstNode(annotation) || !("typeAnnotation" in annotation)) return undefined;
	const typeNode = annotation.typeAnnotation;
	if (!isAstNode(typeNode)) return undefined;
	if (typeNode.type === "TSTypePredicate") return "skip";
	const name =
		typeNode.type === "TSTypeReference" && "typeName" in typeNode ? typeNode.typeName : undefined;
	const isPromise =
		isAstNode(name) &&
		name.type === "Identifier" &&
		(name.name === "Promise" || name.name === "PromiseLike");
	return isPromise
		? undefined
		: { range: [...annotation.range], text: `: Promise<${source.getText(typeNode)}>` };
}

export function hasPromiseCombinatorAncestor(ancestors: readonly unknown[]): boolean {
	for (let i = ancestors.length - 1; i >= 0; i -= 1) {
		const ancestor = ancestors[i];
		if (!isAstNode(ancestor)) continue;
		if (FUNCTION_TYPES.has(ancestor.type)) return false;
		if (!isNode<CallExpressionNode>(ancestor, "CallExpression")) continue;
		const callee = ancestor.callee;
		if (!isNode<MemberExpressionNode>(callee, "MemberExpression")) continue;
		const method = propertyName(callee);
		if (
			method !== undefined &&
			PROMISE_COMBINATORS.has(method) &&
			isNode<IdentifierNode>(callee.object, "Identifier") &&
			callee.object.name === "Promise"
		)
			return true;
	}
	return false;
}

export function needsParensForAwait(parent: AstNode | undefined, call: AstNode): boolean {
	if (!parent || !TIGHTER_PARENT_TYPES.has(parent.type)) return false;
	if (parent.type === "CallExpression" || parent.type === "NewExpression")
		return parent.callee === call;
	if (parent.type === "MemberExpression") return parent.object === call;
	if (parent.type === "TaggedTemplateExpression") return "tag" in parent && parent.tag === call;
	return "expression" in parent && parent.expression === call;
}

export function syncContractSkip(program: ProgramNode): (ancestors: readonly unknown[]) => boolean {
	const names = new Set<string>();
	walk(program, (node) => {
		if (!isNode<CallExpressionNode>(node, "CallExpression")) return;
		if (isArrayCallbackCall(node)) return;
		for (const arg of node.arguments) collectContractArg(arg, names);
	});
	return (ancestors) => isSyncContractCall(ancestors, names);
}

function isSyncContractCall(
	ancestors: readonly unknown[],
	contractNames: ReadonlySet<string>,
): boolean {
	const target = nearestFunction(ancestors);
	if (!target || isAsyncFunction(target.fn)) return false;
	if (isCallbackArgument(target.fn, target.parent)) return true;
	if (hasExportAncestor(ancestors) || hasTypedPortAncestor(ancestors)) return true;
	const name = functionName(target.fn, target.parent);
	return name !== undefined && contractNames.has(name);
}

function collectContractArg(arg: AstNode, names: Set<string>): void {
	if (!SKIP_FUNCTION_TYPES.has(arg.type)) return;
	walk(arg, (node) => {
		if (!isNode<CallExpressionNode>(node, "CallExpression")) return;
		if (isNode(node.callee, "Identifier") && "name" in node.callee) {
			const name = node.callee.name;
			if (typeof name === "string") names.add(name);
		}
	});
}

function isAsyncFunction(fn: AstNode): boolean {
	return "async" in fn && fn.async === true;
}

function isCallbackArgument(fn: AstNode, parent: AstNode | undefined): boolean {
	if (parent?.type !== "CallExpression") return false;
	if (fn.type !== "ArrowFunctionExpression" && fn.type !== "FunctionExpression") return false;
	if (isArrayCallbackCall(parent)) return false;
	return !("callee" in parent && parent.callee === fn);
}

function isArrayCallbackCall(node: AstNode): boolean {
	if (!isNode<CallExpressionNode>(node, "CallExpression")) return false;
	const method = propertyName(node.callee);
	return method !== undefined && ARRAY_CALLBACK_METHODS.has(method);
}

function hasExportAncestor(ancestors: readonly unknown[]): boolean {
	return ancestors.some(
		(ancestor) =>
			isAstNode(ancestor) &&
			(ancestor.type === "ExportNamedDeclaration" || ancestor.type === "ExportDefaultDeclaration"),
	);
}

function hasTypedPortAncestor(ancestors: readonly unknown[]): boolean {
	for (const ancestor of ancestors) {
		if (!isAstNode(ancestor)) continue;
		if (ancestor.type === "VariableDeclarator" && isTypedDeclarator(ancestor)) return true;
		if (
			(ancestor.type === "ClassDeclaration" || ancestor.type === "ClassExpression") &&
			"implements" in ancestor &&
			Array.isArray(ancestor.implements) &&
			ancestor.implements.length > 0
		)
			return true;
	}
	return false;
}

function isTypedDeclarator(node: AstNode): boolean {
	if (!("id" in node) || !isAstNode(node.id)) return false;
	if ("typeAnnotation" in node.id && node.id.typeAnnotation) return true;
	return "init" in node && isAstNode(node.init) && node.init.type === "TSSatisfiesExpression";
}

function functionName(fn: AstNode, parent: AstNode | undefined): string | undefined {
	if ("id" in fn && isAstNode(fn.id) && fn.id.type === "Identifier" && "name" in fn.id) {
		return typeof fn.id.name === "string" ? fn.id.name : undefined;
	}
	if (!parent) return undefined;
	if (parent.type === "VariableDeclarator" && "id" in parent) return exportedName(parent.id);
	if (parent.type === "Property" || parent.type === "MethodDefinition") {
		return "key" in parent ? exportedName(parent.key) : undefined;
	}
	return undefined;
}

function walk(node: unknown, visit: (node: AstNode) => void): void {
	if (!isAstNode(node)) return;
	visit(node);
	for (const [key, value] of Object.entries(node)) {
		if (NON_CHILD_KEYS.has(key)) continue;
		if (Array.isArray(value)) {
			for (const child of value) walk(child, visit);
		} else {
			walk(value, visit);
		}
	}
}
