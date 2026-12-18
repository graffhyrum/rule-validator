import { resolve } from "node:path";
import { BACKUP_DIR } from "../plan/constants.ts";

export type Journal = {
	entries: { original: string; backup: string }[];
	created: string[];
};

/** Load the recovery journal, or an empty one when no migration ran yet. */
export async function loadJournal(root: string): Promise<Journal> {
	const file = Bun.file(resolve(root, BACKUP_DIR, "manifest.json"));
	if (!(await file.exists())) return { entries: [], created: [] };
	try {
		const parsed: unknown = await file.json();
		if (!isRecord(parsed) || !Array.isArray(parsed.entries) || !Array.isArray(parsed.created))
			return { entries: [], created: [] };
		return {
			entries: parsed.entries.filter(isEntry),
			created: parsed.created.filter(isString),
		};
	} catch {
		return { entries: [], created: [] };
	}
}

/** Persist the journal and its paths index as one recovery snapshot. */
export async function saveJournal(root: string, journal: Journal): Promise<void> {
	await Bun.write(
		resolve(root, BACKUP_DIR, "manifest.json"),
		`${JSON.stringify({ entries: journal.entries, created: journal.created }, null, "\t")}\n`,
	);
	await Bun.write(
		resolve(root, BACKUP_DIR, "paths.txt"),
		journal.entries.map((entry) => `${entry.backup}\t${entry.original}\n`).join(""),
	);
}

function isRecord(value: unknown): value is Record<string, unknown> {
	return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isString(value: unknown): value is string {
	return typeof value === "string";
}

function isEntry(value: unknown): value is Journal["entries"][number] {
	return isRecord(value) && typeof value.original === "string" && typeof value.backup === "string";
}
