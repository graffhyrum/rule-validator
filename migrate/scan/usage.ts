/** Find old `rule-validator` gate invocations inside one line of text. */

export type Command = {
	readonly start: number;
	readonly end: number;
	readonly files: readonly string[];
	readonly filesFrom: string | null;
	readonly unconvertible: readonly string[];
	readonly recognized: boolean;
};

type Token = {
	readonly value: string;
	readonly start: number;
	readonly end: number;
	readonly quoted: boolean;
};

const BIN = "rule-validator";

const RUNNER =
	/(?:^|[\s"'`(=])((?:bun\s+run|npm\s+run|npm\s+exec|pnpm\s+exec|yarn\s+run|bunx|npx|bun|npm|pnpm|yarn))\s+$/;

export function findCommands(line: string) {
	return binStarts(line).flatMap((bin) => {
		const command = readCommand(line, bin);

		return command === undefined ? [] : [command];
	});
}

function binStarts(line: string) {
	const starts: number[] = [];
	let from = 0;

	while (true) {
		const at = line.indexOf(BIN, from);

		if (at === -1) return starts;

		const before = at === 0 ? "" : (line[at - 1] ?? "");
		const after = line[at + BIN.length];
		const leftOk = before === "" || /[\s"'`(=]/.test(before);
		const rightOk = after === undefined || /[\s"'`),;]/.test(after);

		if (leftOk && rightOk) starts.push(at);

		from = at + BIN.length;
	}
}

function readCommand(line: string, bin: number) {
	const start = runnerStart(line, bin);
	const tokens = tokenize(line, bin + BIN.length);
	const files: string[] = [];
	const unconvertible: string[] = [];
	let filesFrom: string | null = null;
	let collecting = false;
	let end = bin + BIN.length;
	let recognized = false;

	for (let index = 0; index < tokens.length; index += 1) {
		const token = tokens[index];

		if (token === undefined) break;

		const value = clean(token.value);

		if (value === "") continue;

		if (collecting && isFlag(value)) {
			collecting = false;
		}

		if (collecting) {
			if (hasExpansion(token, value)) {
				unconvertible.push("shell expansion needs manual migration");

				break;
			}

			if (!isPath(value)) break;

			files.push(value);

			end = tokenEnd(token, value);

			continue;
		}

		if (value === "doctor") {
			unconvertible.push("doctor command");

			recognized = true;

			end = tokenEnd(token, value);

			continue;
		}

		if (value === "--files") {
			collecting = true;

			recognized = true;

			end = tokenEnd(token, value);

			continue;
		}

		if (
			value === "--files-from" ||
			value === "--renames-from" ||
			value === "--baseline" ||
			value === "--report"
		) {
			recognized = true;

			const next = tokens[index + 1];

			if (next === undefined || isFlag(clean(next.value))) {
				unconvertible.push(`${value} without a value`);

				end = tokenEnd(token, value);

				continue;
			}

			const argument = clean(next.value);

			index += 1;

			end = tokenEnd(next, argument);

			if (hasExpansion(next, argument))
				unconvertible.push("shell expansion needs manual migration");

			if (value === "--files-from") filesFrom = argument;
			else if (value === "--report") unconvertible.push(`--report ${argument}`);
			else unconvertible.push(`${value} baseline policy`);

			continue;
		}

		if (value === "--json" || value === "--seed" || value === "--update-baseline") {
			unconvertible.push(value);

			recognized = true;

			end = tokenEnd(token, value);

			continue;
		}

		if (isFlag(value)) {
			unconvertible.push(`unknown flag ${value}`);

			recognized = true;

			end = tokenEnd(token, value);

			continue;
		}

		if (isPath(value)) {
			unconvertible.push(`positional pattern ${value}`);

			recognized = true;

			end = tokenEnd(token, value);

			continue;
		}

		break;
	}

	if (!recognized) return undefined;

	return { start, end, files, filesFrom, unconvertible, recognized };
}

function runnerStart(line: string, bin: number) {
	const match = RUNNER.exec(line.slice(0, bin));

	if (match === null || match[1] === undefined) return bin;

	return match.index + match[0].indexOf(match[1]);
}

function tokenize(line: string, from: number) {
	const tokens: Token[] = [];
	const pattern = /\s*("[^"]*"|'[^']*'|`[^`]*`|[^\s]+)/g;

	pattern.lastIndex = from;

	let match = pattern.exec(line);

	while (match !== null) {
		const raw = match[1];

		if (raw === undefined) break;

		tokens.push({
			value: raw,
			start: match.index + match[0].lastIndexOf(raw),
			end: match.index + match[0].length,
			quoted: raw.startsWith('"') || raw.startsWith("'") || raw.startsWith("`"),
		});

		match = pattern.exec(line);
	}

	return tokens;
}

function clean(raw: string) {
	return raw.replace(/^["'`(,]+/, "").replace(/["'`,;)]+$/, "");
}

function tokenEnd(token: Token, value: string) {
	if (token.quoted) return token.end;

	return token.end - (token.value.length - (token.value.lastIndexOf(value) + value.length));
}

function isFlag(value: string) {
	return value.startsWith("-");
}

function isPath(value: string) {
	return !isFlag(value) && /[./]/.test(value) && !/[|&;]/.test(value);
}

function hasExpansion(token: Token, value: string) {
	if (token.value.startsWith("'") && token.value.endsWith("'")) return false;

	return /[`$]/.test(value);
}
