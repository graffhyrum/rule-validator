import { checkCoverageThreshold, runCoverageTests } from "./coverage-gate.ts";
import { exitWith, planStepExit } from "./exit-status.ts";
import { readStepOutcomeU0 } from "../step/step-result-view.ts";

if (import.meta.main) {
	await main();
}

async function main(): Promise<void> {
	const testOutcome = await runCoverageTests();
	if (readStepOutcomeU0(testOutcome)[0] !== "passed") {
		exitWith(planStepExit(testOutcome, "coverage: test"));
	}
	const thresholdOutcome = await checkCoverageThreshold();
	if (readStepOutcomeU0(thresholdOutcome)[0] !== "passed") {
		exitWith(planStepExit(thresholdOutcome));
	}
}
