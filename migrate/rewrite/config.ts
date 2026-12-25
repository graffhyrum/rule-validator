import { PACK_JSON, PACK_TS_SPECIFIER, RULE_VALIDATOR_CONFIG } from "../plan/pack.ts";
import { objectShape, withoutComments } from "./structure.ts";

export type PatchResult =
	| { readonly ok: true; readonly after: string; readonly changed: boolean }
	| { readonly ok: false };

export const NEW_CONFIG = `{\n\t"extends": [${JSON.stringify(PACK_JSON)}]\n}\n`;

export function patchJson(text: string, target: string) {
	const parsed = parseJsonc(text);

	if (parsed === null) return { ok: false };

	const shape = objectShape(text, "root");

	if (shape === undefined) return { ok: false };

	const current = parsed.extends;
	let already = false;

	if (Array.isArray(current)) already = current.includes(target);
	else if (current !== undefined) already = current === target;

	if (already) return { ok: true, after: text, changed: false };

	if (typeof shape.property !== "object") return insertExtends(text, shape.brace, target);

	const value = shape.property.value;

	const replacement = value.startsWith("[")
		? extendArray(value, target)
		: `[${value}, ${JSON.stringify(target)}]`;

	return {
		ok: true,
		after: text.slice(0, shape.property.start) + replacement + text.slice(shape.property.end),
		changed: true,
	};
}

export function patchTs(text: string) {
	const clean = withoutComments(text);

	const hasImport = new RegExp(
		`\\bimport\\s+(?:type\\s+)?\\{[^}]*\\b${RULE_VALIDATOR_CONFIG}\\b[^}]*\\}\\s*from\\s*["'][^"']*["']`,
	).test(clean);

	const importLine = `import { ${RULE_VALIDATOR_CONFIG} } from "${PACK_TS_SPECIFIER}";\n`;
	let after = hasImport ? text : importLine + text;

	const shape = objectShape(after, "defineConfig");

	if (shape === undefined || typeof shape.property === "string") return { ok: false };

	if (shape.property === undefined) {
		const rest = after.slice(shape.brace + 1);

		const entry = rest.trimStart().startsWith("}")
			? `\n\t\textends: [${RULE_VALIDATOR_CONFIG}]\n\t`
			: `\n\t\textends: [${RULE_VALIDATOR_CONFIG}],`;

		after = after.slice(0, shape.brace + 1) + entry + rest;
	} else {
		const value = shape.property.value;
		let replacement: string | undefined;

		if (value.startsWith("[")) {
			const inner = value.slice(1, -1);

			if (!new RegExp(`\\b${RULE_VALIDATOR_CONFIG}\\b`).test(withoutComments(inner)))
				replacement =
					inner.trim().length === 0
						? `[${RULE_VALIDATOR_CONFIG}]`
						: `[${RULE_VALIDATOR_CONFIG},${inner}]`;
		} else if (!new RegExp(`\\b${RULE_VALIDATOR_CONFIG}\\b`).test(value)) {
			replacement = `[${RULE_VALIDATOR_CONFIG}, ${value}]`;
		}

		if (replacement !== undefined)
			after = after.slice(0, shape.property.start) + replacement + after.slice(shape.property.end);
	}

	return { ok: true, after, changed: after !== text };
}

function extendArray(value: string, target: string) {
	const inner = value.slice(1, -1);

	return inner.trim().length === 0
		? `[${JSON.stringify(target)}]`
		: `[${JSON.stringify(target)},${value.slice(1)}`;
}

function insertExtends(text: string, brace: number, target: string) {
	const rest = text.slice(brace + 1);
	const line = `\n\t"extends": [${JSON.stringify(target)}]`;
	const replacement = rest.trimStart().startsWith("}") ? `${line}\n` : `${line},`;

	return { ok: true, after: text.slice(0, brace + 1) + replacement + rest, changed: true };
}

function parseJsonc(text: string) {
	try {
		const value: unknown = JSON.parse(withoutComments(text).replace(/,\s*([}\]])/g, "$1"));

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
