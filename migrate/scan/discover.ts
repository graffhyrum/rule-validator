/** Surfaces old gates live in. Root is exempt from deslop's wide-directory check. */

import { BACKUP_DIR } from "../plan/constants.ts";

const PATTERNS = [
	"package.json",
	"bunfig.toml",
	"scripts/**/*.ts",
	".githooks/*",
	".cursor/hooks.json",
	".github/workflows/*",
	"**/*.sh",
	"AGENTS.md",
	"README.md",
	"docs/**/*.md",
	"documents/**/*.md",
] as const;

const SKIP_PREFIXES = [
	"node_modules/",
	".git/",
	"dist/",
	"coverage/",
	"benchmark/corpus/",
	`${BACKUP_DIR}/`,
] as const;

export async function discover(root: string): Promise<readonly string[]> {
	const found = new Set<string>();
	for (const pattern of PATTERNS) {
		for await (const path of new Bun.Glob(pattern).scan(root)) {
			const relative = path.replaceAll("\\", "/");
			if (SKIP_PREFIXES.some((prefix) => relative.startsWith(prefix))) continue;
			found.add(relative);
		}
	}
	return [...found].sort();
}
