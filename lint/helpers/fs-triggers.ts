import type {
	AstNode,
	CallExpressionNode,
	ObjectExpressionNode,
	PropertyNode,
	TSAsExpressionNode,
} from "../oxlint-types.d.ts";
import { exportedName } from "./ast.ts";
import { isNode, isStringLiteral } from "./guards.ts";

export type FsCallShape = Pick<CallExpressionNode, "arguments">;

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
	const encoding = encodingOf(call);
	if (encoding !== undefined && encoding !== "utf8" && encoding !== "utf-8") return true;
	return call.arguments.some((arg) => hasObjectProperty(arg, "flag"));
}

function isIncompatibleWrite(call: FsCallShape): boolean {
	for (const arg of call.arguments) {
		if (hasObjectProperty(arg, "mode")) return true;
		const flag = objectPropertyString(arg, "flag", false);
		if (flag !== undefined && flag !== "w") return true;
		const encoding = objectPropertyString(arg, "encoding");
		if (encoding !== undefined && encoding !== "utf8" && encoding !== "utf-8") return true;
	}
	return false;
}

function isIncompatibleCopy(call: FsCallShape): boolean {
	return call.arguments.length > 2;
}

function encodingOf(call: FsCallShape): string | undefined {
	const second = call.arguments[1];
	if (!second) return undefined;
	if (isStringLiteral(second)) return second.value.toLowerCase();
	return objectPropertyString(second, "encoding");
}

function objectProperties(object: AstNode | undefined): readonly PropertyNode[] {
	if (!isNode<ObjectExpressionNode>(object, "ObjectExpression")) return [];
	const properties: PropertyNode[] = [];
	for (const prop of object.properties as readonly AstNode[]) {
		if (isNode<PropertyNode>(prop, "Property")) properties.push(prop);
	}
	return properties;
}

function hasObjectProperty(object: AstNode | undefined, wanted: string): boolean {
	return objectProperties(object).some((prop) => exportedName(prop.key) === wanted);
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
