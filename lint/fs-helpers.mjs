// fs-helpers for the local rv rules.

import { FS_MODULES, literalString, propertyName } from "./ast-helpers.mjs";
import { isIdentifierNamed } from "./naming-helpers.mjs";

export const REPLACEABLE_FS = new Set([
	"readFile",
	"readFileSync",
	"writeFile",
	"writeFileSync",
	"existsSync",
	"unlink",
	"unlinkSync",
	"copyFile",
	"copyFileSync",
]);

export function moduleKind(specifier) {
	if (!FS_MODULES.has(specifier)) return undefined;
	return specifier.endsWith("promises") ? "fs-promises" : "fs";
}

export function requireSpecifier(node) {
	if (!node || node.type !== "CallExpression") return undefined;
	if (!isIdentifierNamed(node.callee, "require")) return undefined;
	const first = node.arguments[0];
	if (!literalString(first)) return undefined;
	return first.value;
}

export function isRequireFs(node) {
	const spec = requireSpecifier(node);
	return spec !== undefined && FS_MODULES.has(spec);
}

function unwrapAs(node) {
	let current = node;
	while (current && current.type === "TSAsExpression") current = current.expression;
	return current;
}

function objectPropertyString(object, wanted, lowercase = true) {
	if (!object || object.type !== "ObjectExpression") return undefined;
	for (const prop of object.properties) {
		if (prop.type !== "Property") continue;
		const key = prop.key && (prop.key.name ?? prop.key.value);
		if (key !== wanted) continue;
		const value = unwrapAs(prop.value);
		if (literalString(value)) return lowercase ? value.value.toLowerCase() : value.value;
	}
	return undefined;
}

function encodingOf(call) {
	const second = call.arguments[1];
	if (!second) return undefined;
	if (literalString(second)) return second.value.toLowerCase();
	return objectPropertyString(second, "encoding");
}

export function shouldSkipFsCall(symbol, call) {
	if (symbol === "writeFile" || symbol === "writeFileSync") {
		for (const arg of call.arguments) {
			const flag = objectPropertyString(arg, "flag", false);
			if (flag !== undefined && (/^a/.test(flag) || flag.includes("x"))) return true;
		}
		return false;
	}
	if (symbol === "copyFile" || symbol === "copyFileSync") {
		return call.arguments.length > 2;
	}
	if (symbol === "readFile" || symbol === "readFileSync") {
		const encoding = encodingOf(call);
		return encoding === "base64" || encoding === "hex";
	}
	return false;
}

export function fsMessage(symbol, call) {
	if (symbol === "readFile" || symbol === "readFileSync") {
		const encoding = encodingOf(call);
		if (encoding === "utf8" || encoding === "utf-8") {
			return `Prefer Bun.file(path).text() over ${symbol} for UTF-8 reads.`;
		}
		return `Prefer Bun.file(path).bytes() over ${symbol}.`;
	}
	return `Prefer Bun over ${symbol}.`;
}

export function resolveFsCall(call, bindings) {
	const callee = call.callee;
	if (callee.type === "Identifier") {
		return bindings.namedLocals.get(callee.name);
	}
	if (callee.type !== "MemberExpression") return undefined;
	const symbol = propertyName(callee);
	if (!symbol || !REPLACEABLE_FS.has(symbol)) return undefined;
	const object = callee.object;
	if (isRequireFs(object)) return symbol;
	if (object.type === "Identifier") {
		if (bindings.moduleLocals.has(object.name) || bindings.promisesAliases.has(object.name)) {
			return symbol;
		}
		return undefined;
	}
	if (object.type === "MemberExpression" && propertyName(object) === "promises") {
		const root = object.object;
		if (root.type === "Identifier" && bindings.moduleLocals.get(root.name) === "fs") {
			return symbol;
		}
		if (isRequireFs(root)) return symbol;
	}
	return undefined;
}
