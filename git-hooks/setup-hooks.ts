import { spawn } from "../quality-gate/adapters/process/command.ts";

if (import.meta.main) {
	process.exit(await main());
}

async function main() {
	if (!(await Bun.file(".git").exists())) return 0;

	const proc = spawn(["git", "config", "core.hooksPath", ".githooks"], {
		stdout: "inherit",
		stderr: "inherit",
	});

	return proc.exited;
}
