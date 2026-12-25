import { runCoverageTests, runCrap4ts } from "./coverage-gate.ts";
import { runThenCheck } from "../use-cases/run-then-check.ts";

if (import.meta.main) {
	await main();
}

async function main() {
	await runThenCheck({
		run: runCoverageTests,
		check: runCrap4ts,
		runLabel: "crap4ts: coverage",
		checkLabel: "crap4ts: score",
	}).execute();
}
