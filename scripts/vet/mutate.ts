import { exitWith, planStepExit } from "./check/exit-status.ts";
import { runCommandStep } from "./report/capture.ts";

// An unscoped scan rewrites node_modules (the discovery exclude does not match
// a top-level node_modules path), and `--seed` cannot take a file list. These
// sources are fully killed by `bun test --bail`.
const MUTATION_TARGETS = [
	"src/support/config/assertions.ts",
	"src/support/paths/exclude-patterns.ts",
	"src/support/paths/paths.ts",
] as const;

async function main(): Promise<void> {
	const listPath = `/tmp/rule-validator-mutate-${process.pid}.txt`;
	await Bun.write(listPath, `${MUTATION_TARGETS.join("\n")}\n`);

	const controller = new AbortController();
	const onSigint = () => controller.abort();
	process.on("SIGINT", onSigint);

	try {
		const outcome = await runCommandStep(
			["mutate4ts", "--files-from", listPath, "--test-command", "bun test --bail"],
			{ signal: controller.signal, interruptSignal: "SIGINT", killTimeoutMs: null },
		);
		await Bun.file(listPath).delete();
		exitWith(planStepExit(outcome, "mutate4ts"));
	} finally {
		process.off("SIGINT", onSigint);
	}
}

if (import.meta.main) {
	await main();
}
