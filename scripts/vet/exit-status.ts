import type { StepOutcome } from "./step-result.ts";

export type InterruptSignal = "SIGINT" | "SIGTERM";

export const EXIT_CODES = {
	ok: 0,
	invalidPlan: 2,
	unexpectedError: 1,
	aborted: 130,
	spawnError: 127,
} as const;

export type ExitPlan = {
	readonly code: number;
	readonly header?: string;
	readonly stdout: string;
	readonly stderr: string;
};

export function signalExitCode(signal: InterruptSignal): number {
	return signal === "SIGINT" ? 130 : 143;
}

export function planStepExit(outcome: StepOutcome, label?: string): ExitPlan {
	switch (outcome.kind) {
		case "passed":
			return { code: EXIT_CODES.ok, stdout: "", stderr: "" };
		case "failed":
			return {
				code: outcome.exitCode,
				...(label === undefined ? {} : { header: `${label} failed (exit ${outcome.exitCode})\n` }),
				stdout: outcome.stdout,
				stderr: outcome.stderr,
			};
		case "cancelled":
			return {
				code: EXIT_CODES.aborted,
				...(label === undefined
					? {}
					: { header: `${label} failed (exit ${EXIT_CODES.aborted})\n` }),
				stdout: outcome.stdout,
				stderr: outcome.stderr,
			};
		default:
			return outcome satisfies never;
	}
}

export function exitWith(plan: ExitPlan): never {
	if (plan.header !== undefined) process.stderr.write(plan.header);
	if (plan.stdout.length > 0) process.stdout.write(plan.stdout);
	if (plan.stderr.length > 0) process.stderr.write(plan.stderr);
	process.exit(plan.code);
}
