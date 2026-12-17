/** Build a deterministic, reviewable plan without touching the filesystem. */

import { resolve } from "node:path";
import { WRAPPER_SOURCE } from "../rewrite/command.ts";
import { mergeHooks } from "../rewrite/hooks.ts";
import { rewriteText } from "../rewrite/text.ts";
import { discover } from "../scan/discover.ts";
import { LEGACY_BASELINES, LEGACY_CONFIG, WRAPPER_PATH } from "./constants.ts";
import type { Action, Flag, Plan } from "./types.ts";

const DEFAULT_HOOKS = '{\n\t"version": 1,\n\t"hooks": {}\n}\n';

export async function buildPlan(root: string): Promise<Plan> {
	const actions: Action[] = [];
	const flags: Flag[] = [];
	let needsWrapper = false;

	for (const path of await discover(root)) {
		if (path === "package.json" || path === ".cursor/hooks.json") continue;
		const text = await read(root, path);
		if (text === null) continue;
		const result = rewriteText(text);
		for (const detail of result.flags) flags.push({ path, detail });
		if (result.after === text) continue;
		actions.push({ kind: "rewrite", path, before: text, after: result.after });
		if (result.after.includes(WRAPPER_PATH)) needsWrapper = true;
	}

	const packageText = await read(root, "package.json");
	if (packageText !== null) {
		const result = rewriteScripts(packageText);
		for (const detail of result.flags) flags.push({ path: "package.json", detail });
		if (result.after !== packageText) {
			actions.push({
				kind: "rewrite",
				path: "package.json",
				before: packageText,
				after: result.after,
			});
			if (result.after.includes(WRAPPER_PATH)) needsWrapper = true;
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
	if (needsWrapper && wrapper !== WRAPPER_SOURCE) {
		actions.push({ kind: "write", path: WRAPPER_PATH, content: WRAPPER_SOURCE });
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

async function read(root: string, path: string): Promise<string | null> {
	const file = Bun.file(resolve(root, path));
	return (await file.exists()) ? file.text() : null;
}

async function exists(root: string, path: string): Promise<boolean> {
	return Bun.file(resolve(root, path)).exists();
}

function rewriteScripts(text: string): { after: string; flags: readonly string[] } {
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
	for (const [name, value] of Object.entries(scripts)) {
		if (typeof value !== "string") continue;
		const result = rewriteText(value);
		for (const detail of result.flags) flags.push(`script ${name}: ${detail}`);
		if (result.after === value) continue;
		scripts[name] = result.after;
		changed = true;
	}
	if (!changed) return { after: text, flags };
	return { after: `${JSON.stringify(parsed, null, "\t")}\n`, flags };
}

function isRecord(value: unknown): value is Record<string, unknown> {
	return typeof value === "object" && value !== null && !Array.isArray(value);
}
