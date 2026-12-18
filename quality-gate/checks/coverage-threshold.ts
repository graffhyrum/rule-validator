import { checkCoverageThreshold, runCoverageTests } from "./coverage-gate.ts";
import { runThenCheck } from "../use-cases/run-then-check.ts";

if (import.meta.main) {
	await main();
}

async function main() {
	await runThenCheck({
		run: runCoverageTests,
		check: checkCoverageThreshold,
		runLabel: "coverage: test",
	}).execute();
}
