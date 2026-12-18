import { runCoverageTests, runCrap4ts } from "./coverage-gate.ts";
import { exitWith, planStepExit } from "../policy/exit-status.ts";
import { readStepOutcomeU0 } from "../policy/step/step-result-view.ts";

if (import.meta.main) {
	await main();
}

async function main() {
	const testOutcome = await runCoverageTests();

	if (readStepOutcomeU0(testOutcome)[0] !== "passed") {
		exitWith(planStepExit(testOutcome, "crap4ts: coverage"));
	}

	const crapOutcome = await runCrap4ts();

	if (readStepOutcomeU0(crapOutcome)[0] !== "passed") {
		exitWith(planStepExit(crapOutcome, "crap4ts: score"));
	}
}
