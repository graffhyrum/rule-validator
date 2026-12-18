import { runCoverageTests, runCrap4ts } from "./coverage-gate.ts";
import { exitWith, planStepExit } from "../policy/exit-status.ts";
import { readStepOutcome } from "../policy/step/step-result-view.ts";

if (import.meta.main) {
	await main();
}

async function main() {
	const testOutcome = await runCoverageTests();

	if (readStepOutcome(testOutcome).kind !== "passed") {
		exitWith(planStepExit(testOutcome, "crap4ts: coverage"));
	}

	const crapOutcome = await runCrap4ts();

	if (readStepOutcome(crapOutcome).kind !== "passed") {
		exitWith(planStepExit(crapOutcome, "crap4ts: score"));
	}
}
