import { appendMetric } from "./metrics.ts";

export async function runFullVet(hook: "pre-push" | "pre-merge-commit"): Promise<number> {
	const started = Bun.nanoseconds();
	const proc = Bun.spawn(["bun", "run", "vet"], {
		stdout: "inherit",
		stderr: "inherit",
		stdin: "inherit",
	});
	const exitCode = await proc.exited;
	await appendMetric({
		timestamp: new Date().toISOString(),
		hook,
		durationMs: elapsedMs(started),
		exitCode,
	});
	return exitCode;
}

function elapsedMs(started: number): number {
	return Math.round((Bun.nanoseconds() - started) / 1_000_000);
}
