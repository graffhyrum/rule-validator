const inside = Bun.spawnSync(["git", "rev-parse", "--is-inside-work-tree"], {
	stdout: "pipe",
	stderr: "pipe",
});

if (inside.exitCode !== 0) process.exit(0);
if (new TextDecoder().decode(inside.stdout).trim() !== "true") process.exit(0);

const configured = Bun.spawnSync(["git", "config", "core.hooksPath", "githooks"], {
	stdout: "inherit",
	stderr: "inherit",
});
process.exit(configured.exitCode ?? 1);
