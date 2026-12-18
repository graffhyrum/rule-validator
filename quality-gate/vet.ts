import { runCommandStep } from "./adapters/process/capture.ts";
import { checkCoverageThreshold, runCoverageTests, runCrap4ts } from "./checks/coverage-gate.ts";
import { EXIT_CODES, signalExitCode } from "./policy/exit-status.ts";
import type { GateStep } from "./policy/plan.ts";
import { runGate } from "./use-cases/run-gate.ts";
import { createReporter, readReporter } from "./adapters/reporting/reporter.ts";
import type { StepOutcome } from "./policy/step/step-result.ts";
import { readGateOutcomeU0 } from "./policy/plan-view.ts";
import { readStepOutcomeU0 } from "./policy/step/step-result-view.ts";

export type ConcurrentVetStepId =
	| "fmt"
	| "audit"
	| "check"
	| "lint"
	| "test"
	| "stepdown"
	| "rules"
	| "crap4ts"
	| "deslop-please-ts";

export type VetCliCommand =
	| { readonly kind: "run"; readonly quiet: boolean }
	| { readonly kind: "help" }
	| { readonly kind: "error"; readonly message: string };

export const VET_USAGE = "Usage: bun run vet [--quiet | -q] [--help | -h]\n";

export const VET_STEPS = [
	{
		kind: "concurrent",
		id: "fmt",
		label: "fmt",
		after: [],
		run: (signal) => runCommandStep(["bun", "fmt", "--no-script", "--check"], { signal }),
	},
	{
		kind: "concurrent",
		id: "audit",
		label: "audit",
		after: ["fmt"],
		run: (signal) => runCommandStep(["bun", "audit"], { signal }),
	},
	{
		kind: "concurrent",
		id: "check",
		label: "check",
		after: ["audit"],
		run: (signal) => runCommandStep(["bun", "check"], { signal }),
	},
	{
		kind: "concurrent",
		id: "lint",
		label: "lint",
		after: ["check"],
		run: (signal) => runCommandStep(["bun", "lint", "--type-aware", "--no-script"], { signal }),
	},
	{
		kind: "concurrent",
		id: "test",
		label: "test",
		after: ["lint"],
		run: (signal) => runTestsWithCoverage(signal),
	},
	{
		kind: "concurrent",
		id: "stepdown",
		label: "stepdown",
		after: ["test"],
		run: (signal) =>
			runCommandStep(["stepdown-rule", "quality-gate/**/*.ts", "git-hooks/**/*.ts"], { signal }),
	},
	{
		kind: "concurrent",
		id: "rules",
		label: "rules",
		after: ["stepdown"],
		run: (signal) =>
			runCommandStep(["bun", "lint", "--no-script", "--config", "lint/.oxlintrc.json"], { signal }),
	},
	{
		kind: "concurrent",
		id: "crap4ts",
		label: "crap4ts",
		after: ["rules"],
		run: (signal) => runCrap4ts(signal),
	},
	{
		kind: "concurrent",
		id: "deslop-please-ts",
		label: "deslop-please-ts",
		after: ["crap4ts"],
		run: (signal) => runCommandStep(["deslop-please-ts"], { signal }),
	},
] satisfies readonly GateStep<ConcurrentVetStepId, never>[];

async function runTestsWithCoverage(signal: AbortSignal) {
	const tests: StepOutcome = await runCoverageTests(signal);

	if (readStepOutcomeU0(tests)[0] !== "passed") return tests;

	return checkCoverageThreshold(signal);
}

if (import.meta.main) {
	await main();
}

async function main() {
	const command = parseVetArgs(process.argv.slice(2));

	switch (command.kind) {
		case "help":
			process.stdout.write(VET_USAGE);

			process.exitCode = EXIT_CODES.ok;

			return;
		case "error":
			process.stderr.write(`${command.message}\n${VET_USAGE}`);

			process.exitCode = EXIT_CODES.invalidPlan;

			return;
		case "run": {
			const reporter = createReporter({
				mode: command.quiet ? "quiet" : "auto",
				stream: process.stderr,
				stdout: process.stdout,
				env: process.env,
			});

			const controller = new AbortController();
			const signalGuard = attachOsSignals(controller);

			try {
				const outcome = await runGate(VET_STEPS, {
					signal: controller.signal,
					onEvent: readReporter(reporter)[0],
				});

				process.exitCode = signalGuard.terminationCode() ?? readGateOutcomeU0(outcome)[1];
			} finally {
				signalGuard.detach();

				readReporter(reporter)[1]();
			}

			return;
		}
		default:
			return command satisfies never;
	}
}

export function parseVetArgs(argv: readonly string[]) {
	let quiet = false;

	for (const arg of argv) {
		if (arg === "--help" || arg === "-h") {
			return { kind: "help" } satisfies VetCliCommand;
		}

		if (arg === "--quiet" || arg === "-q") {
			quiet = true;

			continue;
		}

		return { kind: "error", message: `unknown argument: ${arg}` } satisfies VetCliCommand;
	}

	return { kind: "run", quiet } satisfies VetCliCommand;
}

function attachOsSignals(controller: AbortController) {
	let code: number | undefined;

	const handleSignal = (exitCode: number) => () => {
		if (code !== undefined) return;

		code = exitCode;

		controller.abort();
	};

	const onSigint = handleSignal(signalExitCode("SIGINT"));
	const onSigterm = handleSignal(signalExitCode("SIGTERM"));

	process.on("SIGINT", onSigint);

	process.on("SIGTERM", onSigterm);

	return {
		detach: () => {
			process.off("SIGINT", onSigint);

			process.off("SIGTERM", onSigterm);
		},
		terminationCode: () => code,
	};
}
