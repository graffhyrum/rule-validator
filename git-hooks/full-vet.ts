import { runHookCommand } from "../quality-gate/adapters/process/command.ts";
import { elapsedMs } from "../quality-gate/adapters/process/time.ts";
import { appendMetric } from "../quality-gate/adapters/reporting/metrics.ts";

export async function runFullVet(hook: "pre-push" | "pre-merge-commit") {
	const started = Bun.nanoseconds();

	const exitCode = await runHookCommand(["bun", "run", "vet"]);

	await appendMetric({
		timestamp: new Date().toISOString(),
		hook,
		durationMs: elapsedMs(started),
		exitCode,
	});

	return exitCode;
}
