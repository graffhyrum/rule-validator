/** Apply a plan once. Existing content that already matches is skipped. */

import { rm } from "node:fs/promises";
import { resolve } from "node:path";
import { BACKUP_DIR } from "../plan/constants.ts";
import type { Action, ApplyResult, Plan } from "../plan/types.ts";
import { backUp } from "./backup.ts";

export async function applyPlan(root: string, plan: Plan): Promise<ApplyResult> {
	const applied: string[] = [];
	const skipped: string[] = [];
	const created: string[] = [];
	const rollback: { original: string; backup: string }[] = [];

	for (const action of plan.actions) {
		const current = await read(root, action.path);
		const desired = desiredContent(action);
		if (action.kind === "move" && current === null) {
			skipped.push(action.path);
			continue;
		}
		if (desired !== undefined && current === desired) {
			skipped.push(action.path);
			continue;
		}
		if (current !== null) {
			rollback.push({ original: action.path, backup: await backUp(root, action.path) });
		} else if (action.kind === "write") {
			created.push(action.path);
		}
		if (action.kind === "move") {
			await rm(resolve(root, action.path));
		} else {
			const content = action.kind === "write" ? action.content : action.after;
			await Bun.write(resolve(root, action.path), content);
		}
		applied.push(action.path);
	}

	if (rollback.length > 0 || created.length > 0) {
		await Bun.write(
			resolve(root, BACKUP_DIR, "manifest.json"),
			`${JSON.stringify({ entries: rollback, created }, null, "\t")}\n`,
		);
		await Bun.write(
			resolve(root, BACKUP_DIR, "paths.txt"),
			rollback.map((entry) => `${entry.backup}\t${entry.original}\n`).join(""),
		);
	}

	return { applied, skipped, created, rollback };
}

function desiredContent(action: Action): string | undefined {
	if (action.kind === "move") return undefined;
	if (action.kind === "write") return action.content;
	return action.after;
}

async function read(root: string, path: string): Promise<string | null> {
	const file = Bun.file(resolve(root, path));
	return (await file.exists()) ? file.text() : null;
}
