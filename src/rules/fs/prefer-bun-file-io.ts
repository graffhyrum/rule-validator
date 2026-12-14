import * as ts from "typescript";
import { hasCopyFileFlagsArg } from "./flags/copy-file-flags.js";
import { ensureBindings, resolveFsCall, type ResolvedFsCall } from "./fs-file-bindings.js";
import { formatMessage, formatReadMessage } from "./replaceable-fs-symbols.js";
import { createViolation, type ASTRule, type RuleContext } from "../registry/rule.js";
import { is } from "../../typescript/compiler.ts";
import { hasNonBunWriteFlag } from "./flags/write-file-non-bun-flag.js";
import { readResolvedFsCall } from "./fs-binding-text.ts";
import { readRuleContext } from "../registry/rule.ts";

export const preferBunFileIoRule: ASTRule = {
	name: "prefer-bun-file-io",
	description: "Prefer Bun.file / Bun.write over replaceable node:fs file I/O APIs",
	severity: "warning",
	visit(context: RuleContext, node: ts.Node): void {
		if (!is.callExpression(node)) {
			return;
		}
		reportCall(context, node);
	},
};

function reportCall(context: RuleContext, call: ts.CallExpression): void {
	const bindings = ensureBindings(readRuleContext(context)[1]);
	const resolved = resolveFsCall(call, bindings);
	if (resolved === undefined) {
		return;
	}
	if (shouldSkipWriteCall(resolved, call)) {
		return;
	}
	if (shouldSkipCopyCall(resolved, call)) {
		return;
	}
	if (shouldSkipEncodedRead(resolved, call)) {
		return;
	}
	createViolation(context, readResolvedFsCall(resolved)[1], messageForCall(resolved, call));
}

function shouldSkipWriteCall(resolved: ResolvedFsCall, call: ts.CallExpression): boolean {
	if (
		readResolvedFsCall(resolved)[0] !== "writeFile" &&
		readResolvedFsCall(resolved)[0] !== "writeFileSync"
	) {
		return false;
	}
	return hasNonBunWriteFlag(call);
}

function shouldSkipCopyCall(resolved: ResolvedFsCall, call: ts.CallExpression): boolean {
	if (
		readResolvedFsCall(resolved)[0] !== "copyFile" &&
		readResolvedFsCall(resolved)[0] !== "copyFileSync"
	) {
		return false;
	}
	return hasCopyFileFlagsArg(call);
}

function shouldSkipEncodedRead(resolved: ResolvedFsCall, call: ts.CallExpression): boolean {
	if (
		readResolvedFsCall(resolved)[0] !== "readFile" &&
		readResolvedFsCall(resolved)[0] !== "readFileSync"
	) {
		return false;
	}
	const encoding = readEncodingLiteral(call);
	return encoding === "base64" || encoding === "hex";
}

function messageForCall(resolved: ResolvedFsCall, call: ts.CallExpression): string {
	const symbol = readResolvedFsCall(resolved)[0];
	if (symbol === "readFile" || symbol === "readFileSync") {
		const encoding = readEncodingLiteral(call);
		const utf8 = encoding === "utf8" || encoding === "utf-8";
		return formatReadMessage(symbol, utf8);
	}
	return formatMessage(symbol);
}

function readEncodingLiteral(call: ts.CallExpression): string | undefined {
	const second = call.arguments[1];
	if (second === undefined) {
		return undefined;
	}
	if (ts.isStringLiteral(second)) {
		return second.text.toLowerCase();
	}
	if (!ts.isObjectLiteralExpression(second)) {
		return undefined;
	}
	for (const prop of second.properties) {
		if (!ts.isPropertyAssignment(prop)) {
			continue;
		}
		if (!isEncodingPropertyName(prop.name)) {
			continue;
		}
		const value = ts.isAsExpression(prop.initializer)
			? prop.initializer.expression
			: prop.initializer;
		if (ts.isStringLiteral(value)) {
			return value.text.toLowerCase();
		}
	}
	return undefined;
}

function isEncodingPropertyName(name: ts.PropertyName): boolean {
	if (ts.isIdentifier(name)) {
		return name.text === "encoding";
	}
	if (ts.isStringLiteral(name)) {
		return name.text === "encoding";
	}
	return false;
}
