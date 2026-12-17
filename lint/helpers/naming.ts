import type { AstNode, IdentifierNode } from "../oxlint-types.d.ts";
import { isNode } from "./guards.ts";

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
