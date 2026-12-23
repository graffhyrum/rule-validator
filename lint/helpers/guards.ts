import type {
	AstNode,
	IdentifierNode,
	ImportSpecifierNode,
	StringLiteral,
} from "../oxlint-types.d.ts";

export function isStringLiteral(node: unknown): node is StringLiteral {
	return isAstNode(node) && node.type === "Literal" && typeof node.value === "string";
}

export function isIdentifierNamed(node: AstNode | undefined, name: string): boolean {
	return isNode<IdentifierNode>(node, "Identifier") && node.name === name;
}

export function isImportSpecifierNode(node: AstNode | undefined): node is ImportSpecifierNode {
	return (
		node?.type === "ImportSpecifier" ||
		node?.type === "ImportDefaultSpecifier" ||
		node?.type === "ImportNamespaceSpecifier"
	);
}

export function isAstNode(value: unknown): value is AstNode {
	return typeof value === "object" && value !== null && typeof (value as AstNode).type === "string";
}

export function isNode<T extends AstNode>(node: AstNode | undefined, type: T["type"]): node is T {
	return node?.type === type;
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
