import { resolve } from "node:path";
import { WRAPPER_SOURCE } from "../rewrite/command.ts";
import { NEW_CONFIG, patchJson, patchTs } from "../rewrite/config.ts";
import { mergeHooks } from "../rewrite/hooks.ts";
import { rewriteText } from "../rewrite/text.ts";
import { detectConfig } from "../scan/config.ts";
import { discover } from "../scan/discover.ts";
import { PACK_JSON, PACK_JSONC } from "./pack.ts";
import { LEGACY_BASELINES, LEGACY_CONFIG, WRAPPER_PATH } from "./paths.ts";
import type { Action, Flag } from "./types.ts";

const DEFAULT_HOOKS = '{\n\t"version": 1,\n\t"hooks": {}\n}\n';

export async function buildPlan(root: string) {
	const actions: Action[] = [];
	const flags: Flag[] = [];
	let needsWrapper = false;

	const config = await detectConfig(root);

	if (config.form === "json" || config.form === "jsonc") {
		const target = config.form === "json" ? PACK_JSON : PACK_JSONC;
		const result = patchJson(config.text, target);

		if (!result.ok) flags.push({ path: config.path, detail: "unparseable config" });
		else if (result.changed)
			actions.push({
				kind: "rewrite",
				path: config.path,
				before: config.text,
				after: result.after,
			});
	} else if (config.form === "ts") {
		const result = patchTs(config.text);

		if (!result.ok) flags.push({ path: config.path, detail: "unparseable config" });
		else if (result.changed)
			actions.push({
				kind: "rewrite",
				path: config.path,
				before: config.text,
				after: result.after,
			});
	} else if (config.form === "none") {
		actions.push({ kind: "write", path: ".oxlintrc.json", content: NEW_CONFIG });
	} else if (config.form === "ambiguous") {
		flags.push({
			path: config.paths.join(", "),
			detail: "multiple consumer configs found; nothing written",
		});
	}

	for (const path of await discover(root)) {
		if (path === "package.json" || path === ".cursor/hooks.json" || path === WRAPPER_PATH) continue;

		const text = await read(root, path);

		if (text === null) continue;

		const result = rewriteText(text, singleQuoteEscape(path));

		for (const detail of result.flags) flags.push({ path, detail });

		if (result.usesWrapper) needsWrapper = true;

		if (result.after === text) continue;

		actions.push({ kind: "rewrite", path, before: text, after: result.after });
	}

	const packageText = await read(root, "package.json");

	if (packageText !== null) {
		const result = rewriteScripts(packageText);

		for (const detail of result.flags) flags.push({ path: "package.json", detail });

		if (result.usesWrapper) needsWrapper = true;

		if (result.after !== packageText) {
			actions.push({
				kind: "rewrite",
				path: "package.json",
				before: packageText,
				after: result.after,
			});
		}
	}

	const hooksText = await read(root, ".cursor/hooks.json");

	const merged = mergeHooks(hooksText ?? DEFAULT_HOOKS);

	if (!merged.ok) {
		flags.push({ path: ".cursor/hooks.json", detail: "unparseable hooks file" });
	} else if (merged.changed) {
		actions.push(
			hooksText === null
				? { kind: "write", path: ".cursor/hooks.json", content: merged.after }
				: {
						kind: "hooks",
						path: ".cursor/hooks.json",
						before: hooksText,
						after: merged.after,
					},
		);
	}

	const wrapper = await read(root, WRAPPER_PATH);

	if (needsWrapper) {
		if (wrapper !== WRAPPER_SOURCE)
			actions.push({ kind: "write", path: WRAPPER_PATH, content: WRAPPER_SOURCE });
	} else if (wrapper !== null) {
		const result = rewriteText(wrapper, singleQuoteEscape(WRAPPER_PATH));

		for (const detail of result.flags) flags.push({ path: WRAPPER_PATH, detail });

		if (result.after !== wrapper)
			actions.push({ kind: "rewrite", path: WRAPPER_PATH, before: wrapper, after: result.after });
	}

	for (const path of [LEGACY_CONFIG, ...LEGACY_BASELINES]) {
		if (!(await exists(root, path))) continue;

		actions.push({ kind: "move", path });

		flags.push({
			path,
			detail:
				path === LEGACY_CONFIG
					? "exclusions were not converted"
					: "baseline debt policy was not converted",
		});
	}

	return { actions, flags };
}

async function read(root: string, path: string) {
	const file = Bun.file(resolve(root, path));

	return (await file.exists()) ? file.text() : null;
}

async function exists(root: string, path: string) {
	return Bun.file(resolve(root, path)).exists();
}

function rewriteScripts(text: string) {
	let parsed: unknown;

	try {
		parsed = JSON.parse(text);
	} catch {
		return { after: text, flags: ["unparseable package.json"] };
	}

	if (!isRecord(parsed) || !isRecord(parsed.scripts)) return { after: text, flags: [] };

	const scripts = parsed.scripts;
	const flags: string[] = [];
	let changed = false;
	let usesWrapper = false;

	for (const [name, value] of Object.entries(scripts)) {
		if (typeof value !== "string") continue;

		const result = rewriteText(value);

		for (const detail of result.flags) flags.push(`script ${name}: ${detail}`);

		if (result.usesWrapper) usesWrapper = true;

		if (result.after === value) continue;

		scripts[name] = result.after;

		changed = true;
	}

	if (!changed) return { after: text, flags, usesWrapper };

	return { after: `${JSON.stringify(parsed, null, "\t")}\n`, flags, usesWrapper };
}

function singleQuoteEscape(path: string) {
	return path.endsWith(".yml") || path.endsWith(".yaml") ? "''" : "\\'";
}

function isRecord(value: unknown): value is Record<string, unknown> {
	return typeof value === "object" && value !== null && !Array.isArray(value);
}
