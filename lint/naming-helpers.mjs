// naming-helpers for the local rv rules.

export const GUARD_NAME = /^(is|has)[A-Z]/;

export const ASSERT_NAME = /^(is|has|assert)[A-Z]/;

export const PREDICATE_OWNERS = new Set([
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

export function isIdentifierNamed(node, name) {
	return Boolean(node && node.type === "Identifier" && node.name === name);
}
