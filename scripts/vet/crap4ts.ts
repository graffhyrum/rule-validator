import { runCoverageTests, runCrap4ts } from "./coverage-gate.ts";
import { exitWith, planStepExit } from "./exit-status.ts";

if (import.meta.main) {
	await main();
}

async function main(): Promise<void> {
	const testOutcome = await runCoverageTests();
	if (testOutcome.kind !== "passed") {
		exitWith(planStepExit(testOutcome, "crap4ts: coverage"));
	}
	const crapOutcome = await runCrap4ts();
	if (crapOutcome.kind !== "passed") {
		exitWith(planStepExit(crapOutcome, "crap4ts: score"));
	}
}
