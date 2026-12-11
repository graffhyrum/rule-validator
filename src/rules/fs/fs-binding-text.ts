import * as ts from "typescript";

export function findImportClause(spec: ts.ImportSpecifier): ts.ImportClause | undefined {
	let current: ts.Node | undefined = spec.parent;
	while (current !== undefined) {
		if (ts.isImportClause(current)) {
			return current;
		}
		current = current.parent;
	}
	return undefined;
}
export function identifierOrStringText(node: ts.Node): string | undefined {
	if (ts.isIdentifier(node)) {
		return node.text;
	}
	if (ts.isStringLiteral(node)) {
		return node.text;
	}
	return undefined;
}

export function readResolvedFsCall<T>(value: T) {
	const view = value as {
		readonly symbol: T extends { symbol?: infer V } ? V : never;
		readonly reportNode: T extends { reportNode?: infer V } ? V : never;
	};
	return [view.symbol, view.reportNode] as [typeof view.symbol, typeof view.reportNode];
}
export function readFileBindings<T>(value: T) {
	const view = value as {
		readonly namedLocals: T extends { namedLocals?: infer V } ? V : never;
		readonly promisesAliases: T extends { promisesAliases?: infer V } ? V : never;
	};
	return [view.namedLocals, view.promisesAliases] as [
		typeof view.namedLocals,
		typeof view.promisesAliases,
	];
}
