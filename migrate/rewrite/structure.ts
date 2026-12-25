type Token = {
	readonly kind: "string" | "punct" | "word";
	readonly value: string;
	readonly start: number;
	readonly end: number;
};

type Property = {
	readonly start: number;
	readonly end: number;
	readonly value: string;
};

type ObjectShape = {
	readonly brace: number;
	readonly property: Property | "unsupported" | undefined;
};

const PUNCTUATION = new Set([
	"{",
	"}",
	"[",
	"]",
	"(",
	")",
	":",
	",",
	";",
	".",
	"=",
	"+",
	"-",
	"*",
	"!",
]);

export function objectShape(text: string, mode: "root" | "defineConfig") {
	const all = tokenize(text);
	let braceIndex = -1;

	if (mode === "root") {
		braceIndex = all.findIndex((token) => token.kind === "punct" && token.value === "{");
	} else {
		const defineAt = all.findIndex(
			(token, index) =>
				token.kind === "word" && token.value === "defineConfig" && all[index + 1]?.value === "(",
		);

		const paren = all[defineAt + 1];

		if (defineAt === -1 || paren?.value !== "(") return undefined;

		braceIndex = all.findIndex(
			(token, index) => index > defineAt + 1 && token.kind === "punct" && token.value === "{",
		);
	}

	if (braceIndex === -1) return undefined;

	let depth = 0;

	for (let index = braceIndex + 1; index < all.length; index += 1) {
		const token = all[index];

		if (token === undefined) break;

		if (token.kind === "punct" && (token.value === "{" || token.value === "[")) {
			depth += 1;

			continue;
		}

		if (token.kind === "punct" && (token.value === "}" || token.value === "]")) {
			if (depth === 0) {
				if (token.value === "}") return { brace: all[braceIndex]?.start ?? 0, property: undefined };

				break;
			}

			depth -= 1;

			continue;
		}

		if (depth !== 0 || keyOf(token) !== "extends") continue;

		const colon = all[index + 1];

		if (colon?.value !== ":") continue;

		const value = all[index + 2];

		if (value === undefined) return undefined;

		const shape: ObjectShape = { brace: all[braceIndex]?.start ?? 0, property: undefined };

		if (value.kind === "string") {
			return {
				...shape,
				property: { start: value.start, end: value.end, value: text.slice(value.start, value.end) },
			};
		}

		if (value.kind === "punct" && value.value === "[") {
			const close = closingBracket(all, index + 3);

			if (close === undefined) return undefined;

			return {
				...shape,
				property: { start: value.start, end: close.end, value: text.slice(value.start, close.end) },
			};
		}

		return { ...shape, property: "unsupported" };
	}

	return undefined;
}

export function withoutComments(text: string) {
	return text.replace(
		/("(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*'|`(?:[^`\\]|\\.)*`)|\/\/.*|\/\*[\s\S]*?\*\//g,
		(_all, quoted: string | undefined) => quoted ?? "",
	);
}

function closingBracket(all: readonly Token[], from: number) {
	let depth = 1;

	for (let index = from; index < all.length; index += 1) {
		const token = all[index];

		if (token === undefined) break;

		if (token.kind !== "punct") continue;

		if (token.value === "[") depth += 1;
		else if (token.value === "]") {
			depth -= 1;

			if (depth === 0) return token;
		}
	}

	return undefined;
}

function keyOf(token: Token) {
	if (token.kind !== "string" && token.kind !== "word") return undefined;

	if (token.kind === "string") {
		if (token.value.startsWith('"')) {
			try {
				return JSON.parse(token.value) as unknown;
			} catch {
				return undefined;
			}
		}

		return token.value.slice(1, -1);
	}

	return token.value;
}

function tokenize(text: string) {
	const tokens: Token[] = [];
	let index = 0;

	while (index < text.length) {
		const char = text[index];

		if (char === undefined) break;

		if (/\s/u.test(char)) {
			index += 1;

			continue;
		}

		if (char === "/" && text[index + 1] === "/") {
			index += 2;

			while (index < text.length && text[index] !== "\n") index += 1;

			continue;
		}

		if (char === "/" && text[index + 1] === "*") {
			const close = text.indexOf("*/", index + 2);

			index = close === -1 ? text.length : close + 2;

			continue;
		}

		if (char === '"' || char === "'" || char === "`") {
			const start = index;

			index += 1;

			while (index < text.length) {
				const current = text[index];

				if (current === "\\") {
					index += 2;

					continue;
				}

				if (current === char) {
					index += 1;

					break;
				}

				index += 1;
			}

			tokens.push({ kind: "string", value: text.slice(start, index), start, end: index });

			continue;
		}

		if (PUNCTUATION.has(char)) {
			tokens.push({ kind: "punct", value: char, start: index, end: index + 1 });

			index += 1;

			continue;
		}

		const start = index;

		while (index < text.length) {
			const current = text[index];

			if (current === undefined || /\s/u.test(current) || PUNCTUATION.has(current)) break;

			if (current === '"' || current === "'" || current === "`") break;

			if (current === "/" && (text[index + 1] === "/" || text[index + 1] === "*")) break;

			index += 1;
		}

		tokens.push({ kind: "word", value: text.slice(start, index), start, end: index });
	}

	return tokens;
}
