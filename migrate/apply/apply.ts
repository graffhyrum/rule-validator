import { rm } from "node:fs/promises";
import { resolve } from "node:path";
import type { Action, ApplyResult, Plan } from "../plan/types.ts";
import { backUp } from "./backup.ts";
import { loadJournal, saveJournal } from "./journal.ts";

export async function applyPlan(root: string, plan: Plan): Promise<ApplyResult> {
	const applied: string[] = [];
	const skipped: string[] = [];
	const journal = await loadJournal(root);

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

		if (current !== null && !journal.entries.some((entry) => entry.original === action.path)) {
			journal.entries.push({ original: action.path, backup: await backUp(root, action.path) });
		}
		if (current === null && action.kind === "write" && !journal.created.includes(action.path)) {
			journal.created.push(action.path);
		}
		await saveJournal(root, journal);

		if (action.kind === "move") {
			await rm(resolve(root, action.path));
		} else {
			const content = action.kind === "write" ? action.content : action.after;
			await Bun.write(resolve(root, action.path), content);
		}
		applied.push(action.path);
	}

	return {
		applied,
		skipped,
		created: [...journal.created],
		rollback: journal.entries.map((entry) => ({ ...entry })),
	};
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
