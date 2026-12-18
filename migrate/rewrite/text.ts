import { findCommands } from "../scan/usage.ts";
import { replacement } from "./command.ts";

export type TextRewrite = {
	readonly after: string;
	readonly flags: readonly string[];
};

const CONTINUATION_FLAG = "line continuation needs manual migration";

export function rewriteText(text: string): TextRewrite {
	const flags: string[] = [];
	const lines = text.split(/(?<=\n)/);
	const rewritten = lines.map((line, index) => {
		if (continued(lines, index) && findCommands(line).length > 0) {
			flags.push(CONTINUATION_FLAG);
			return line;
		}
		return rewriteLine(line, flags);
	});
	return { after: rewritten.join(""), flags };
}

function continued(lines: readonly string[], index: number): boolean {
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

function rewriteLine(line: string, flags: string[]): string {
	const commands = findCommands(line);
	if (commands.length === 0) return line;
	let out = "";
	let cursor = 0;
	let changed = false;
	for (const command of commands) {
		if (command.unconvertible.length > 0) {
			flags.push(...command.unconvertible);
			continue;
		}
		changed = true;
		out += line.slice(cursor, command.start) + replacement(command);
		cursor = command.end;
	}
	if (!changed) return line;
	return out + line.slice(cursor);
}
