import type { AstNode, StringLiteral } from "../oxlint-types.d.ts";

export function isAstNode(value: unknown): value is AstNode {
	return typeof value === "object" && value !== null && typeof (value as AstNode).type === "string";
}

export function isNode<T extends AstNode>(node: AstNode | undefined, type: T["type"]): node is T {
	return node?.type === type;
}

export function isStringLiteral(node: unknown): node is StringLiteral {
	return isAstNode(node) && node.type === "Literal" && typeof node.value === "string";
}
