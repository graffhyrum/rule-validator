import { findCommands } from "../scan/usage.ts";
import { replacement } from "./command.ts";

export type TextRewrite = {
	readonly after: string;
	readonly flags: readonly string[];
	readonly usesWrapper: boolean;
};

const CONTINUATION_FLAG = "line continuation needs manual migration";

export function rewriteText(text: string, singleQuoteEscape = "\\'") {
	const flags: string[] = [];
	const lines = text.split(/(?<=\n)/);

	const rewritten = lines.map((line, index) => {
		if (continued(lines, index) && findCommands(line).length > 0) {
			flags.push(CONTINUATION_FLAG);

			return { line, usesWrapper: false };
		}

		return rewriteLine(line, flags, singleQuoteEscape);
	});

	return {
		after: rewritten.map((entry) => entry.line).join(""),
		flags,
		usesWrapper: rewritten.some((entry) => entry.usesWrapper),
	};
}

function continued(lines: readonly string[], index: number) {
	const line = lines[index];

	if (line === undefined) return false;

	if (line.trimEnd().endsWith("\\")) return true;

	for (let previous = index - 1; previous >= 0; previous -= 1) {
		const candidate = lines[previous];

		if (candidate === undefined || !candidate.trimEnd().endsWith("\\")) break;

		return true;
	}

	return false;
}

function rewriteLine(line: string, flags: string[], singleQuoteEscape: string) {
	const commands = findCommands(line);

	if (commands.length === 0) return { line, usesWrapper: false };

	let out = "";
	let cursor = 0;
	let changed = false;
	let usesWrapper = false;

	for (const command of commands) {
		if (command.unconvertible.length > 0) {
			flags.push(...command.unconvertible);

			continue;
		}

		changed = true;

		const quote = enclosingQuote(line, command.start);
		const encoded = encodeForSource(replacement(command), quote, singleQuoteEscape);

		out += line.slice(cursor, command.start) + encoded;

		cursor = command.end;

		if (command.filesFrom !== null) usesWrapper = true;
	}

	if (!changed) return { line, usesWrapper: false };

	return { line: out + line.slice(cursor), usesWrapper };
}

function enclosingQuote(line: string, at: number) {
	let quote: "'" | '"' | "`" | undefined;

	for (let index = 0; index < at; index += 1) {
		const char = line[index];

		if (quote !== undefined) {
			if (char === "\\") {
				index += 1;

				continue;
			}

			if (char === quote) quote = undefined;
		} else if (char === "'" || char === '"' || char === "`") {
			quote = char;
		}
	}

	return quote;
}

function encodeForSource(value: string, quote: string | undefined, singleQuoteEscape: string) {
	if (quote === "'") return value.replaceAll("\\", "\\\\").replaceAll("'", singleQuoteEscape);

	if (quote === '"') return value.replaceAll("\\", "\\\\").replaceAll('"', '\\"');

	if (quote === "`")
		return value.replaceAll("\\", "\\\\").replaceAll("`", "\\`").replaceAll("${", "\\${");

	return value;
}
