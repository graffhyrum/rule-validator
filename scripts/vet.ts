import { runCommandStep } from "./vet/report/capture.ts";
import { checkCoverageThreshold, runCoverageTests, runCrap4ts } from "./vet/check/coverage-gate.ts";
import { EXIT_CODES, signalExitCode } from "./vet/check/exit-status.ts";
import type { GateStep } from "./vet/plan/gate-plan.ts";
import { runGate } from "./vet/plan/gate-runner.ts";
import { createReporter, readReporter } from "./vet/report/reporter.ts";
import type { StepOutcome } from "./vet/step/step-result.ts";
import { readGateOutcomeU0 } from "./vet/plan/gate-plan-view.ts";
import { readStepOutcomeU0 } from "./vet/step/step-result-view.ts";

export type ConcurrentVetStepId =
	| "fmt"
	| "audit"
	| "check"
	| "lint"
	| "test"
	| "stepdown"
	| "rule-validator"
	| "crap4ts"
	| "deslop-please-ts";

export type ExclusiveVetStepId = "mutate4ts";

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
			runCommandStep(["stepdown-rule", "src/**/*.ts", "scripts/**/*.ts"], { signal }),
	},
	{
		kind: "concurrent",
		id: "rule-validator",
		label: "rule-validator",
		after: ["stepdown"],
		run: (signal) => runCommandStep(["bun", "src/cli/cli.ts"], { signal }),
	},
	{
		kind: "concurrent",
		id: "crap4ts",
		label: "crap4ts",
		after: ["rule-validator"],
		run: (signal) => runCrap4ts(signal),
	},
	{
		kind: "concurrent",
		id: "deslop-please-ts",
		label: "deslop-please-ts",
		after: ["crap4ts"],
		run: (signal) => runCommandStep(["deslop-please-ts"], { signal }),
	},
	{
		kind: "exclusive",
		id: "mutate4ts",
		label: "mutate4ts",
		run: (signal) => runMutate4ts(signal),
	},
] satisfies readonly GateStep<ConcurrentVetStepId, ExclusiveVetStepId>[];

async function runMutate4ts(signal: AbortSignal): Promise<StepOutcome> {
	const listPath = `/tmp/rule-validator-mutate-${process.pid}.txt`;
	await Bun.write(listPath, `${(await listProductSources()).join("\n")}\n`);
	return runCommandStep(
		["mutate4ts", "--files-from", listPath, "--test-command", "bun test --bail"],
		{ signal, interruptSignal: "SIGINT", killTimeoutMs: null },
	);
}

// Scoped like the template's single-file mutation. An unscoped scan rewrites
// node_modules (the discovery exclude does not match a top-level node_modules
// path), and `--seed` cannot take a file list. These sources are fully killed
// by `bun test --bail`.
const MUTATION_TARGETS = [
	"src/support/config/assertions.ts",
	"src/support/paths/exclude-patterns.ts",
	"src/support/paths/paths.ts",
] as const;

function listProductSources(): readonly string[] {
	return MUTATION_TARGETS;
}

async function runTestsWithCoverage(signal: AbortSignal): Promise<StepOutcome> {
	const tests = await runCoverageTests(signal);
	if (readStepOutcomeU0(tests)[0] !== "passed") return tests;
	return checkCoverageThreshold(signal);
}

if (import.meta.main) {
	await main();
}

async function main(): Promise<void> {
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

export function parseVetArgs(argv: readonly string[]): VetCliCommand {
	let quiet = false;
	for (const arg of argv) {
		if (arg === "--help" || arg === "-h") {
			return { kind: "help" };
		}
		if (arg === "--quiet" || arg === "-q") {
			quiet = true;
			continue;
		}
		return { kind: "error", message: `unknown argument: ${arg}` };
	}
	return { kind: "run", quiet };
}

function attachOsSignals(controller: AbortController): {
	readonly detach: () => void;
	readonly terminationCode: () => number | undefined;
} {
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
