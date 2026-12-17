/** Merge the two shipped hook entries into an existing Cursor hooks file. */

import { HOOK_PATH } from "../plan/constants.ts";

const POST = { command: `bun ${HOOK_PATH}`, matcher: "Write" };
const EDIT = { command: `bun ${HOOK_PATH}` };
const SHIPPED = "rule-validator/lint/rules-after-edit.ts";

export type HooksRewrite =
	| { readonly ok: true; readonly after: string; readonly changed: boolean }
	| { readonly ok: false };

export function mergeHooks(text: string): HooksRewrite {
	let parsed: unknown;
	try {
		parsed = JSON.parse(text);
	} catch {
		return { ok: false };
	}
	if (!isRecord(parsed)) return { ok: false };
	const hooks = isRecord(parsed.hooks) ? parsed.hooks : {};
	const post = asEntries(hooks.postToolUse);
	const edit = asEntries(hooks.afterFileEdit);
	const hasPost = post.some((entry) => isShipped(entry, "Write"));
	const hasEdit = edit.some((entry) => isShipped(entry, undefined));
	const changed = !hasPost || !hasEdit;
	const next = {
		...parsed,
		hooks: {
			...hooks,
			postToolUse: hasPost ? post : [...post, POST],
			afterFileEdit: hasEdit ? edit : [...edit, EDIT],
		},
	};
	return { ok: true, after: `${JSON.stringify(next, null, "\t")}\n`, changed };
}

function isRecord(value: unknown): value is Record<string, unknown> {
	return typeof value === "object" && value !== null && !Array.isArray(value);
}

function asEntries(value: unknown): readonly unknown[] {
	return Array.isArray(value) ? value : [];
}

function isShipped(entry: unknown, matcher: string | undefined): boolean {
	if (!isRecord(entry) || typeof entry.command !== "string") return false;
	if (!entry.command.includes(SHIPPED)) return false;
	return matcher === undefined || entry.matcher === matcher;
}
