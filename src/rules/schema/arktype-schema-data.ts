import * as ts from "typescript";

const ARKTYPE_SPECIFIER = "arktype";
const TYPE_EXPORT = "type";

// Format keywords the ArkType skill places before min, max, and pattern.
const BASIS_PATTERN =
	/\.(alphanumeric|nonnegative|nonpositive|alpha|email|hex|integer|lowercase|negative|numeric|positive|uppercase|url|uuid)\b/g;
const CONSTRAINT_PATTERN = /\.(min|max|pattern)\s*\(/g;
const BARE_INSTANCEOF = /\binstanceof(?!\s*\()/;

export type SchemaIssue =
	| { readonly kind: "bare-instanceof" }
	| { readonly kind: "keyword-order"; readonly constraint: string; readonly basis: string };

export interface ArkBindings {
	readonly typeLocals: ReadonlySet<string>;
	readonly namespaceLocals: ReadonlySet<string>;
}

const bindingsByFile = new WeakMap<ts.SourceFile, ArkBindings>();

const BARE_INSTANCEOF_MESSAGE =
	'ArkType schema strings do not use instanceof. Use a built-in name such as "Date", or type.instanceOf(Class) for a constructor.';

export function arkParts() {
	return [
		ARKTYPE_SPECIFIER,
		TYPE_EXPORT,
		BASIS_PATTERN,
		CONSTRAINT_PATTERN,
		BARE_INSTANCEOF,
		BARE_INSTANCEOF_MESSAGE,
		bindingsByFile,
	] as const;
}
export function readSchemaIssue<T>(value: T) {
	const view = value as {
		readonly kind: T extends { kind?: infer V } ? V : never;
		readonly basis: T extends { basis?: infer V } ? V : never;
		readonly constraint: T extends { constraint?: infer V } ? V : never;
	};
	return [view.kind, view.basis, view.constraint] as [
		typeof view.kind,
		typeof view.basis,
		typeof view.constraint,
	];
}
export function readArkBindings<T>(value: T) {
	const view = value as {
		readonly typeLocals: T extends { typeLocals?: infer V } ? V : never;
		readonly namespaceLocals: T extends { namespaceLocals?: infer V } ? V : never;
	};
	return [view.typeLocals, view.namespaceLocals] as [
		typeof view.typeLocals,
		typeof view.namespaceLocals,
	];
}
