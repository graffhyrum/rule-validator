import type {
	AstNode,
	CallExpressionNode,
	IdentifierNode,
	LiteralNode,
	MemberExpressionNode,
	Scope,
	UnaryExpressionNode,
	Variable,
} from "../oxlint-types.d.ts";
import { isNode } from "./guards.ts";

export const FS_MODULES: ReadonlySet<string> = new Set([
	"fs",
	"node:fs",
	"fs/promises",
	"node:fs/promises",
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
