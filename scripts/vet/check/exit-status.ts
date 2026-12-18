import type { StepOutcome } from "../step/step-result.ts";
import {
	readStepOutcomeU0,
	readStepOutcomeU1,
	readStepOutcomeU2,
} from "../step/step-result-view.ts";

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

export function signalExitCode(signal: InterruptSignal) {
	return signal === "SIGINT" ? 130 : 143;
}

export function planStepExit(outcome: StepOutcome, label?: string) {
	const kind = readStepOutcomeU0(outcome)[0];

	switch (kind) {
		case "passed":
			return { code: EXIT_CODES.ok, stdout: "", stderr: "" } satisfies ExitPlan;
		case "failed":
			return {
				code: readStepOutcomeU1(outcome)[0],
				...(label === undefined
					? {}
					: { header: `${label} failed (exit ${readStepOutcomeU1(outcome)[0]})\n` }),
				stdout: readStepOutcomeU1(outcome)[1],
				stderr: readStepOutcomeU1(outcome)[2],
			} satisfies ExitPlan;
		case "cancelled":
			return {
				code: EXIT_CODES.aborted,
				...(label === undefined
					? {}
					: { header: `${label} failed (exit ${EXIT_CODES.aborted})\n` }),
				stdout: readStepOutcomeU2(outcome)[0],
				stderr: readStepOutcomeU2(outcome)[1],
			} satisfies ExitPlan;
		default: {
			const missed: never = kind;

			throw new Error(`unexpected outcome ${String(missed)}`);
		}
	}
}

export function exitWith(plan: ExitPlan): never {
	if (plan.header !== undefined) process.stderr.write(plan.header);

	if (plan.stdout.length > 0) process.stdout.write(plan.stdout);

	if (plan.stderr.length > 0) process.stderr.write(plan.stderr);

	process.exit(plan.code);
}
