import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import type {
	AstNode,
	CallExpressionNode,
	IdentifierNode,
	ObjectExpressionNode,
	PropertyNode,
	TSAsExpressionNode,
	Scope,
} from "../oxlint-types.d.ts";
import { exportedName, findVariable } from "./ast.ts";
import { isNode, isStringLiteral } from "./guards.ts";

const NODE_SHEBANG = /^#!.*(?:\/|\s|=)(?:node|deno)(?:\s|$)/;
const tsconfigSkip = new Map<string, boolean>();

export type FsCallShape = Pick<CallExpressionNode, "arguments"> & {
	readonly scope?: Scope;
};

export interface FsFixCall extends FsCallShape {
	readonly text: (node: AstNode) => string;
}

type FixBuilder = (call: FsFixCall) => string | undefined;

interface FsTrigger {
	readonly symbol: string;
	readonly replacement: string;
	readonly guard: (call: FsCallShape) => boolean;
	readonly message: ((call: FsCallShape) => string) | undefined;
}

function fsTrigger(
	symbol: string,
	replacement: string,
	guard: (call: FsCallShape) => boolean = () => false,
	message?: (call: FsCallShape) => string,
): FsTrigger {
	return { symbol, replacement, guard, message };
}

/**
 * Single source of truth for prefer-bun-file-io. Every entry was checked against
 * the pinned Bun runtime with a differential fixture probe; guards exclude
 * argument shapes whose Node and Bun behavior differ.
 */
const FS_TRIGGERS: readonly FsTrigger[] = [
	fsTrigger("readFile", "Bun.file(path).text() / .bytes()", isIncompatibleRead, (call) =>
		readMessage("readFile", call),
	),
	fsTrigger("readFileSync", "Bun.file(path).text() / .bytes()", isIncompatibleRead, (call) =>
		readMessage("readFileSync", call),
	),
	fsTrigger("writeFile", "Bun.write(path, data, { createPath: false })", isIncompatibleWrite),
	fsTrigger("writeFileSync", "Bun.write(path, data, { createPath: false })", isIncompatibleWrite),
	fsTrigger("existsSync", "Bun.file(path).stat() (ENOENT -> false)"),
	fsTrigger("unlink", "Bun.file(path).delete()"),
	fsTrigger("unlinkSync", "Bun.file(path).delete()"),
	fsTrigger("copyFile", "Bun.write(dest, Bun.file(src))", isIncompatibleCopy),
	fsTrigger("copyFileSync", "Bun.write(dest, Bun.file(src))", isIncompatibleCopy),
	fsTrigger("stat", "Bun.file(path).stat()"),
	fsTrigger("statSync", "Bun.file(path).stat()"),
];

const TRIGGERS = new Map(FS_TRIGGERS.map((trigger) => [trigger.symbol, trigger]));

export const FS_TRIGGER_SYMBOLS: readonly string[] = FS_TRIGGERS.map((trigger) => trigger.symbol);
export const FS_TRIGGER_REPLACEMENTS: readonly string[] = FS_TRIGGERS.map(
	(trigger) => trigger.replacement,
);

export function hasFsTrigger(symbol: string): boolean {
	return TRIGGERS.has(symbol);
}

export function shouldSkipFsCall(symbol: string, call: FsCallShape): boolean {
	return TRIGGERS.get(symbol)?.guard(call) ?? true;
}

export function shouldSkipFsFile(source: string, filename: string): boolean {
	if (NODE_SHEBANG.test(source)) return true;
	const tsconfig = nearestTsconfig(filename);
	if (tsconfig === undefined) return false;
	const cached = tsconfigSkip.get(tsconfig);
	if (cached !== undefined) return cached;
	const skip = readTsconfigOmitsBun(tsconfig);
	tsconfigSkip.set(tsconfig, skip);
	return skip;
}

export function nearestTsconfig(filename: string): string | undefined {
	if (filename.length === 0) return undefined;
	let dir = dirname(filename);
	for (;;) {
		const candidate = join(dir, "tsconfig.json");
		if (existsSync(candidate)) return candidate;
		const parent = dirname(dir);
		if (parent === dir) return undefined;
		dir = parent;
	}
}

export function readTsconfigOmitsBun(path: string): boolean {
	try {
		const parsed = Bun.JSONC.parse(readFileSync(path, "utf8")) as {
			readonly compilerOptions?: { readonly types?: unknown };
		};
		const types = parsed.compilerOptions?.types;
		return Array.isArray(types) && !types.includes("bun");
	} catch {
		return false;
	}
}

const FIXES: Readonly<Record<string, FixBuilder>> = {
	readFile: readFix,
	readFileSync: readFix,
	writeFile: writeFix,
	writeFileSync: writeFix,
	unlink: unlinkFix,
	unlinkSync: unlinkFix,
	copyFile: copyFix,
	copyFileSync: copyFix,
	stat: statFix,
	statSync: statFix,
};

export function fsReplacement(symbol: string, call: FsFixCall): string | undefined {
	return FIXES[symbol]?.(call);
}

function argTexts(call: FsFixCall, min: number, max = min): readonly string[] | undefined {
	const args = call.arguments;
	if (args.length < min || args.length > max) return undefined;
	if (args.some((arg) => isNode<AstNode>(arg, "SpreadElement"))) return undefined;
	return args.map((arg) => call.text(arg));
}

function readFix(call: FsFixCall): string | undefined {
	const texts = argTexts(call, 1, 2);
	if (!texts || (texts.length === 2 && !isUtf8EncodingArg(call.arguments[1]))) return undefined;
	const method = encodingOf(call) === undefined ? "bytes" : "text";
	return `Bun.file(${texts[0]}).${method}()`;
}

function writeFix(call: FsFixCall): string | undefined {
	const texts = argTexts(call, 2, 3);
	if (!texts || (texts.length === 3 && !isSafeWriteOptions(call.arguments[2]))) return undefined;
	return `Bun.write(${texts[0]}, ${texts[1]}, { createPath: false })`;
}

function unlinkFix(call: FsFixCall): string | undefined {
	const texts = argTexts(call, 1);
	if (!texts) return undefined;
	return `Bun.file(${texts[0]}).delete()`;
}

function copyFix(call: FsFixCall): string | undefined {
	const texts = argTexts(call, 2);
	if (!texts) return undefined;
	return `Bun.write(${texts[1]}, Bun.file(${texts[0]}))`;
}

function statFix(call: FsFixCall): string | undefined {
	const texts = argTexts(call, 1);
	if (!texts) return undefined;
	return `Bun.file(${texts[0]}).stat()`;
}

export function fsMessage(symbol: string, call: FsCallShape): string {
	const trigger = TRIGGERS.get(symbol);
	if (!trigger) throw new Error(`unknown fs trigger: ${symbol}`);
	if (trigger.message) return trigger.message(call);
	let message = `Prefer ${trigger.replacement} over ${symbol}.`;
	if (symbol === "existsSync") {
		message += " Bun.file(path).exists() is file-only.";
	}
	return message;
}

function readMessage(symbol: string, call: FsCallShape): string {
	const encoding = encodingOf(call);
	if (encoding === "utf8" || encoding === "utf-8") {
		return `Prefer Bun.file(path).text() over ${symbol} for UTF-8 reads.`;
	}
	return `Prefer Bun.file(path).bytes() over ${symbol}.`;
}

function isIncompatibleRead(call: FsCallShape): boolean {
	if (!canInspectOptions(call, 1)) return true;
	const encoding = encodingOf(call);
	if (encoding !== undefined && encoding !== "utf8" && encoding !== "utf-8") return true;
	return call.arguments.some((arg) => hasObjectProperty(arg, "flag"));
}

function isIncompatibleWrite(call: FsCallShape): boolean {
	if (!canInspectOptions(call, 2)) return true;
	for (const arg of call.arguments) {
		if (hasObjectProperty(arg, "mode")) return true;
		const flag = objectPropertyString(arg, "flag", false);
		if (flag !== undefined && flag !== "w") return true;
		const encoding = objectPropertyString(arg, "encoding");
		if (encoding !== undefined && encoding !== "utf8" && encoding !== "utf-8") return true;
	}
	return false;
}

function canInspectOptions(call: FsCallShape, optionIndex: number): boolean {
	if (call.arguments.some((arg) => isNode<AstNode>(arg, "SpreadElement"))) return false;
	const option = unwrapAs(call.arguments[optionIndex]);
	if (!option || isCallback(option) || isProvenCallback(option, call) || isStringLiteral(option)) {
		return true;
	}
	return isInspectableOptionsObject(option);
}

function isCallback(node: AstNode | undefined): boolean {
	return node?.type === "FunctionExpression" || node?.type === "ArrowFunctionExpression";
}

function isProvenCallback(node: AstNode, call: FsCallShape): boolean {
	if (!isNode<IdentifierNode>(node, "Identifier") || !call.scope) return false;
	const variable = findVariable(call.scope, node.name);
	if (!variable) return false;
	return variable.defs.some((def) => {
		if (def.type === "FunctionName") return true;
		if (annotationType(def.name) === "TSFunctionType") return true;
		const init =
			def.node && "init" in def.node
				? unwrapAs((def.node.init ?? undefined) as AstNode | undefined)
				: undefined;
		return init !== undefined && isCallback(init);
	});
}

function annotationType(node: unknown): string | undefined {
	if (!node || typeof node !== "object" || !("typeAnnotation" in node)) return undefined;
	const annotation = node.typeAnnotation;
	if (!annotation || typeof annotation !== "object" || !("typeAnnotation" in annotation)) {
		return undefined;
	}
	const inner = annotation.typeAnnotation;
	if (!inner || typeof inner !== "object" || !("type" in inner) || typeof inner.type !== "string") {
		return undefined;
	}
	return inner.type;
}

function isInspectableOptionsObject(node: AstNode): boolean {
	if (!isNode<ObjectExpressionNode>(node, "ObjectExpression")) return false;
	for (const prop of node.properties as readonly AstNode[]) {
		if (!isNode<PropertyNode>(prop, "Property")) return false;
		if ("computed" in prop && prop.computed === true) return false;
		const key = exportedName(prop.key);
		if (key === undefined) return false;
		if ((key === "flag" || key === "encoding") && !isStringLiteral(unwrapAs(prop.value))) {
			return false;
		}
	}
	return true;
}

function isIncompatibleCopy(call: FsCallShape): boolean {
	return call.arguments.length > 2;
}

function encodingOf(call: FsCallShape): string | undefined {
	const second = unwrapAs(call.arguments[1]);
	if (!second) return undefined;
	if (isStringLiteral(second)) return second.value.toLowerCase();
	return objectPropertyString(second, "encoding");
}

function objectProperties(object: AstNode | undefined): readonly PropertyNode[] {
	const value = unwrapAs(object);
	if (!isNode<ObjectExpressionNode>(value, "ObjectExpression")) return [];
	const properties: PropertyNode[] = [];
	for (const prop of value.properties as readonly AstNode[]) {
		if (isNode<PropertyNode>(prop, "Property")) properties.push(prop);
	}
	return properties;
}

function hasObjectProperty(object: AstNode | undefined, wanted: string): boolean {
	return objectProperties(object).some((prop) => exportedName(prop.key) === wanted);
}

function isUtf8EncodingArg(arg: AstNode | undefined): boolean {
	if (isStringLiteral(arg))
		return arg.value.toLowerCase() === "utf8" || arg.value.toLowerCase() === "utf-8";
	const props = objectProperties(arg);
	return (
		props.length > 0 &&
		props.every(
			(prop) => exportedName(prop.key) === "encoding" && isUtf8String(unwrapAs(prop.value)),
		)
	);
}

function isSafeWriteOptions(arg: AstNode | undefined): boolean {
	const props = objectProperties(arg);
	return (
		props.length > 0 &&
		props.every((prop) => {
			const key = exportedName(prop.key);
			const value = unwrapAs(prop.value);
			if (key === "flag") return isStringLiteral(value) && value.value === "w";
			if (key === "encoding") return isUtf8String(value);
			return false;
		})
	);
}

function isUtf8String(node: AstNode | undefined): boolean {
	if (!isStringLiteral(node)) return false;
	const value = node.value.toLowerCase();
	return value === "utf8" || value === "utf-8";
}

function objectPropertyString(
	object: AstNode | undefined,
	wanted: string,
	lowercase = true,
): string | undefined {
	for (const prop of objectProperties(object)) {
		if (exportedName(prop.key) !== wanted) continue;
		const value = unwrapAs(prop.value);
		if (isStringLiteral(value)) return lowercase ? value.value.toLowerCase() : value.value;
	}
	return undefined;
}

function unwrapAs(node: AstNode | undefined): AstNode | undefined {
	let current = node;
	while (isNode<TSAsExpressionNode>(current, "TSAsExpression")) current = current.expression;
	return current;
}
