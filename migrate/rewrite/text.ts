import { findCommands } from "../scan/usage.ts";
import { replacement } from "./command.ts";

export type TextRewrite = {
	readonly after: string;
	readonly flags: readonly string[];
};

export function rewriteText(text: string): TextRewrite {
	const flags: string[] = [];
	const lines = text.split(/(?<=\n)/);
	const rewritten = lines.map((line) => rewriteLine(line, flags));
	return { after: rewritten.join(""), flags };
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
