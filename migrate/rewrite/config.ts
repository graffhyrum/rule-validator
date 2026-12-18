import { PACK_JSON, PACK_TS_SPECIFIER, RULE_VALIDATOR_CONFIG } from "../plan/constants.ts";

export type PatchResult =
	| { readonly ok: true; readonly after: string; readonly changed: boolean }
	| { readonly ok: false };

export const NEW_CONFIG = `{\n\t"extends": [${JSON.stringify(PACK_JSON)}]\n}\n`;

export function patchJson(text: string, target: string): PatchResult {
	const parsed = parseJsonc(text);
	if (parsed === null) return { ok: false };
	const current = parsed.extends;
	let already = false;
	if (Array.isArray(current)) already = current.includes(target);
	else if (current !== undefined) already = current === target;
	if (already) return { ok: true, after: text, changed: false };

	const match = /"extends"\s*:\s*(\[[^\]]*\]|"(?:[^"\\]|\\.)*")/.exec(text);
	if (match === null || match[1] === undefined) return insertExtends(text, target);

	const value = match[1];
	const start = match.index + match[0].lastIndexOf(value);
	const end = start + value.length;
	const replacement = value.startsWith("[")
		? extendArray(value, target)
		: `[${value}, ${JSON.stringify(target)}]`;
	return { ok: true, after: text.slice(0, start) + replacement + text.slice(end), changed: true };
}

export function patchTs(text: string): PatchResult {
	const importLine = `import { ${RULE_VALIDATOR_CONFIG} } from "${PACK_TS_SPECIFIER}";\n`;
	let after = text.includes(importLine) ? text : importLine + text;
	const defineAt = after.indexOf("defineConfig(");
	if (defineAt === -1) return { ok: false };
	const brace = after.indexOf("{", defineAt);
	if (brace === -1) return { ok: false };

	const object = after.slice(brace);
	const match = /\bextends\s*:\s*\[([^\]]*)\]/.exec(object);
	if (match === null) {
		const rest = object.slice(1);
		const entry = rest.trimStart().startsWith("}")
			? `\n\t\textends: [${RULE_VALIDATOR_CONFIG}]\n\t`
			: `\n\t\textends: [${RULE_VALIDATOR_CONFIG}],`;
		after = after.slice(0, brace + 1) + entry + rest;
	} else if (!match[1]?.includes(RULE_VALIDATOR_CONFIG)) {
		const inner = match[1] ?? "";
		const next =
			inner.trim().length === 0 ? RULE_VALIDATOR_CONFIG : `${RULE_VALIDATOR_CONFIG},${inner}`;
		const at = brace + match.index;
		const full = `${match[0].slice(0, match[0].indexOf("["))}[${next}]`;
		after = after.slice(0, at) + full + after.slice(at + match[0].length);
	}

	return { ok: true, after, changed: after !== text };
}

function extendArray(value: string, target: string): string {
	const inner = value.slice(1, -1);
	return inner.trim().length === 0
		? `[${JSON.stringify(target)}]`
		: `[${JSON.stringify(target)},${value.slice(1)}`;
}

function insertExtends(text: string, target: string): PatchResult {
	const brace = text.indexOf("{");
	if (brace === -1) return { ok: false };
	const rest = text.slice(brace + 1);
	const line = `\n\t"extends": [${JSON.stringify(target)}]`;
	const replacement = rest.trimStart().startsWith("}") ? `${line}\n` : `${line},`;
	return { ok: true, after: text.slice(0, brace + 1) + replacement + rest, changed: true };
}

function parseJsonc(text: string): { readonly extends?: string | readonly string[] } | null {
	try {
		const clean = text
			.replace(
				/("(?:[^"\\]|\\.)*")|(\/\/.*|\/\*[\s\S]*?\*\/)/g,
				(all, quoted: string | undefined) => quoted ?? "",
			)
			.replace(/,\s*([}\]])/g, "$1");
		const value: unknown = JSON.parse(clean);
		if (typeof value !== "object" || value === null || Array.isArray(value)) return null;
		const record = value as { readonly extends?: unknown };
		if (
			record.extends !== undefined &&
			typeof record.extends !== "string" &&
			!Array.isArray(record.extends)
		) {
			return null;
		}
		return record as { readonly extends?: string | readonly string[] };
	} catch {
		return null;
	}
}
