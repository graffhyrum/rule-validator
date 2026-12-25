import { randomUUID } from "node:crypto";
import { rename, rm } from "node:fs/promises";
import { isAbsolute, relative, resolve } from "node:path";
import { BACKUP_DIR } from "../plan/paths.ts";

export type Journal = {
	entries: { original: string; backup: string }[];
	created: string[];
};

/** Load the recovery journal, or an empty one when no migration ran yet. */
export async function loadJournal(root: string) {
	const file = resolve(root, BACKUP_DIR, "manifest.json");

	if (!(await Bun.file(file).exists())) return { entries: [], created: [] };

	let parsed: unknown;

	try {
		parsed = await Bun.file(file).json();
	} catch {
		throw new Error(`invalid recovery journal: ${file}`);
	}

	if (!isRecord(parsed) || !Array.isArray(parsed.entries) || !Array.isArray(parsed.created))
		throw new Error(`invalid recovery journal: ${file}`);

	const backupRoot = resolve(root, BACKUP_DIR, "backup");

	const entries = parsed.entries.map((entry) => {
		if (
			!isEntry(entry) ||
			!within(root, resolve(root, entry.original), entry.original) ||
			!within(backupRoot, resolve(root, entry.backup), entry.backup)
		) {
			throw new Error(`invalid recovery journal path: ${file}`);
		}

		return { original: entry.original, backup: entry.backup };
	});

	const created = parsed.created.map((path) => {
		if (!isString(path) || !within(root, resolve(root, path), path)) {
			throw new Error(`invalid recovery journal path: ${file}`);
		}

		return path;
	});

	return { entries, created };
}

/** Persist the journal and its paths index as one recovery snapshot. */
export async function saveJournal(root: string, journal: Journal) {
	const manifest = resolve(root, BACKUP_DIR, "manifest.json");
	const temporary = `${manifest}.${randomUUID()}.tmp`;
	const content = `${JSON.stringify({ entries: journal.entries, created: journal.created }, null, "\t")}\n`;

	try {
		await Bun.write(temporary, content);

		await rename(temporary, manifest);
	} catch (error) {
		await rm(temporary, { force: true });

		throw error;
	}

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

function within(base: string, target: string, path: string) {
	if (isAbsolute(path)) return false;

	const local = relative(base, target).replaceAll("\\", "/");

	return local !== "" && local !== ".." && !local.startsWith("../");
}
