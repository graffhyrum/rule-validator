import { checkCoverageThreshold, runCoverageTests } from "./coverage-gate.ts";
import { exitWith, planStepExit } from "../policy/exit-status.ts";
import { readStepOutcome } from "../policy/step/step-result-view.ts";

if (import.meta.main) {
	await main();
}

async function main() {
	const testOutcome = await runCoverageTests();

	if (readStepOutcome(testOutcome).kind !== "passed") {
		exitWith(planStepExit(testOutcome, "coverage: test"));
	}

	const thresholdOutcome = await checkCoverageThreshold();

	if (readStepOutcome(thresholdOutcome).kind !== "passed") {
		exitWith(planStepExit(thresholdOutcome));
	}
}
