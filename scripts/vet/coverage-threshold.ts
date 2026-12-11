import { checkCoverageThreshold, runCoverageTests } from "./coverage-gate.ts";
import { exitWith, planStepExit } from "./exit-status.ts";

if (import.meta.main) {
	await main();
}

async function main(): Promise<void> {
	const testOutcome = await runCoverageTests();
	if (testOutcome.kind !== "passed") {
		exitWith(planStepExit(testOutcome, "coverage: test"));
	}
	const thresholdOutcome = await checkCoverageThreshold();
	if (thresholdOutcome.kind !== "passed") {
		exitWith(planStepExit(thresholdOutcome));
	}
}
