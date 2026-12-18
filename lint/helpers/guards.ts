import type { AstNode, IdentifierNode, StringLiteral } from "../oxlint-types.d.ts";

export function isAstNode(value: unknown): value is AstNode {
	return typeof value === "object" && value !== null && typeof (value as AstNode).type === "string";
}

export function isNode<T extends AstNode>(node: AstNode | undefined, type: T["type"]): node is T {
	return node?.type === type;
}

export function isStringLiteral(node: unknown): node is StringLiteral {
	return isAstNode(node) && node.type === "Literal" && typeof node.value === "string";
}

export const GUARD_NAME: RegExp = /^(is|has)[A-Z]/;

export const ASSERT_NAME: RegExp = /^(is|has|assert)[A-Z]/;

export const PREDICATE_OWNERS: ReadonlySet<string> = new Set([
	"FunctionDeclaration",
	"FunctionExpression",
	"MethodDefinition",
	"TSMethodSignature",
	"TSAbstractMethodDefinition",
	"VariableDeclarator",
	"PropertyDefinition",
	"TSPropertySignature",
	"Property",
	"AccessorProperty",
]);

export function isIdentifierNamed(node: AstNode | undefined, name: string): boolean {
	return isNode<IdentifierNode>(node, "Identifier") && node.name === name;
}
