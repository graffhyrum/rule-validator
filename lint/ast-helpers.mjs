// ast-helpers for the local rv rules.

export const FS_MODULES = new Set(["fs", "node:fs", "fs/promises", "node:fs/promises"]);

export function propertyName(node) {
	if (!node || node.type !== "MemberExpression" || node.computed) return undefined;
	const prop = node.property;
	if (prop && prop.type === "Identifier") return prop.name;
	return undefined;
}

export function literalString(node) {
	return node && node.type === "Literal" && typeof node.value === "string";
}

export function findVariable(scope, name) {
	let current = scope;
	while (current) {
		const found = current.set && current.set.get(name);
		if (found) return found;
		current = current.upper;
	}
	return undefined;
}

export function hasImportDef(variable, nodeTypes) {
	return Boolean(
		variable &&
		variable.defs.some(
			(def) => def.type === "ImportBinding" && nodeTypes.has(def.node && def.node.type),
		),
	);
}

export function isExpectCall(node) {
	if (!node || node.type !== "CallExpression") return false;
	return node.callee && node.callee.type === "Identifier" && node.callee.name === "expect";
}

export function isTypeofUnary(node) {
	return Boolean(node && node.type === "UnaryExpression" && node.operator === "typeof");
}

export function isInstanceMember(member) {
	if (!member) return false;
	if (member.static === true) return false;
	return (
		member.type === "MethodDefinition" ||
		member.type === "PropertyDefinition" ||
		member.type === "AccessorProperty" ||
		member.type === "TSAbstractMethodDefinition" ||
		member.type === "TSAbstractPropertyDefinition"
	);
}
