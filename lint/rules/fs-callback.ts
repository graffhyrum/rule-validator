import type { AstNode, IdentifierNode, Scope, TSAsExpressionNode } from "../oxlint-types.d.ts";
import { findVariable } from "../helpers/ast.ts";
import { isNode } from "../helpers/guards.ts";

export function isCallback(node: AstNode | undefined): boolean {
	return node?.type === "FunctionExpression" || node?.type === "ArrowFunctionExpression";
}

export function isProvenCallback(node: AstNode, call: { readonly scope?: Scope }): boolean {
	if (!isNode<IdentifierNode>(node, "Identifier") || !call.scope) return false;
	const variable = findVariable(call.scope, node.name);
	if (!variable) return false;
	return variable.defs.some((def) => {
		if (def.type === "FunctionName") return true;
		if (isCallbackType(annotationNode(def.name), call.scope, new Set())) return true;
		const init =
			def.node && "init" in def.node
				? unwrapAs((def.node.init ?? undefined) as AstNode | undefined)
				: undefined;
		return init !== undefined && isCallback(init);
	});
}

function annotationNode(node: unknown): unknown {
	if (!node || typeof node !== "object" || !("typeAnnotation" in node)) return undefined;
	const annotation = node.typeAnnotation;
	if (!annotation || typeof annotation !== "object" || !("typeAnnotation" in annotation)) {
		return undefined;
	}
	return annotation.typeAnnotation;
}

function isCallbackType(typeNode: unknown, scope: Scope | undefined, seen: Set<string>): boolean {
	if (!typeNode || typeof typeNode !== "object" || !("type" in typeNode)) return false;
	if (typeNode.type === "TSFunctionType") return true;
	if (typeNode.type !== "TSTypeReference" || !scope) return false;
	const name = typeReferenceName(typeNode);
	if (name === undefined || seen.has(name)) return false;
	seen.add(name);
	const variable = findVariable(scope, name);
	if (variable?.defs.some((def) => isLocalTypeNode(def.node))) {
		return variable.defs.some((def) => isCallbackType(resolvedTypeBody(def.node), scope, seen));
	}
	return name.endsWith("Callback");
}

function typeReferenceName(typeNode: object): string | undefined {
	if (!("typeName" in typeNode) || !typeNode.typeName || typeof typeNode.typeName !== "object") {
		return undefined;
	}
	const typeName = typeNode.typeName;
	if (
		"type" in typeName &&
		typeName.type === "Identifier" &&
		"name" in typeName &&
		typeof typeName.name === "string"
	) {
		return typeName.name;
	}
	if (
		"type" in typeName &&
		typeName.type === "TSQualifiedName" &&
		"right" in typeName &&
		typeName.right &&
		typeof typeName.right === "object" &&
		"name" in typeName.right &&
		typeof typeName.right.name === "string"
	) {
		return typeName.right.name;
	}
	return undefined;
}

function isLocalTypeNode(node: unknown): boolean {
	if (!node || typeof node !== "object" || !("type" in node) || typeof node.type !== "string") {
		return false;
	}
	return (
		node.type === "TSTypeAliasDeclaration" ||
		node.type === "TSInterfaceDeclaration" ||
		node.type === "TSEnumDeclaration" ||
		node.type === "ClassDeclaration"
	);
}

function resolvedTypeBody(node: unknown): unknown {
	if (!node || typeof node !== "object" || !("type" in node)) return undefined;
	if (node.type === "TSTypeAliasDeclaration" && "typeAnnotation" in node) {
		return node.typeAnnotation;
	}
	if (node.type === "TSInterfaceDeclaration" && isCallableInterface(node)) {
		return { type: "TSFunctionType" };
	}
	return undefined;
}

function isCallableInterface(node: object): boolean {
	if (!("body" in node) || !node.body || typeof node.body !== "object" || !("body" in node.body)) {
		return false;
	}
	const members = node.body.body;
	if (!Array.isArray(members)) return false;
	return members.some(
		(member) =>
			member !== null &&
			typeof member === "object" &&
			"type" in member &&
			member.type === "TSCallSignatureDeclaration",
	);
}

function unwrapAs(node: AstNode | undefined): AstNode | undefined {
	let current = node;
	while (isNode<TSAsExpressionNode>(current, "TSAsExpression")) current = current.expression;
	return current;
}
