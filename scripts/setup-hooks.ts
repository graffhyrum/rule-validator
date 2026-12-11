import { existsSync } from "node:fs";

async function main(): Promise<number> {
	if (!existsSync(".git")) return 0;
	const proc = Bun.spawn(["git", "config", "core.hooksPath", ".githooks"], {
		stdout: "inherit",
		stderr: "inherit",
	});
	return proc.exited;
}

if (import.meta.main) {
	process.exit(await main());
}
