import { appendMetric } from "../quality-gate/adapters/reporting/metrics.ts";

export async function runFullVet(hook: "pre-push" | "pre-merge-commit") {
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

function elapsedMs(started: number) {
	return Math.round((Bun.nanoseconds() - started) / 1_000_000);
}
