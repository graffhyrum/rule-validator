import { EXIT_CODES } from "../check/exit-status.ts";
import type { ConcurrentStep, ExclusiveStep, GateOutcome, GateStep } from "./gate-plan.ts";
import { readConcurrentStep } from "./gate-plan-view.ts";
import type { FailedStep, StepOutcome, StepReport, StepResult } from "../step/step-result.ts";
import { readStepOutcomeU0, readStepOutcomeU1 } from "../step/step-result-view.ts";

export async function runSingleStep(step: GateStep, signal: AbortSignal, nowNs: () => number) {
	const startNs = nowNs();
	let outcome: StepOutcome;

	try {
		outcome = await readConcurrentStep(step)[4](signal);
	} catch (err) {
		outcome = {
			kind: "failed",
			exitCode: EXIT_CODES.unexpectedError,
			stdout: "",
			stderr: `${err instanceof Error ? err.message : String(err)}\n`,
		};
	}

	const durationMs = nsToMs(nowNs() - startNs);

	const kind = readStepOutcomeU0(outcome)[0];

	switch (kind) {
		case "passed":
			return {
				id: readConcurrentStep(step)[1],
				label: readConcurrentStep(step)[2],
				status: "passed",
				durationMs,
			} satisfies StepResult;
		case "cancelled":
			return {
				id: readConcurrentStep(step)[1],
				label: readConcurrentStep(step)[2],
				status: "cancelled",
				durationMs,
			} satisfies StepResult;
		case "failed":
			return {
				id: readConcurrentStep(step)[1],
				label: readConcurrentStep(step)[2],
				status: "failed",
				durationMs,
				exitCode: readStepOutcomeU1(outcome)[0],
				stdout: readStepOutcomeU1(outcome)[1],
				stderr: readStepOutcomeU1(outcome)[2],
			} satisfies StepResult;
		default: {
			const missed: never = kind;

			throw new Error(`unexpected outcome ${String(missed)}`);
		}
	}
}

export function collectOrderedReports(
	steps: readonly GateStep[],
	reportsById: ReadonlyMap<string, StepReport>,
) {
	const reports: StepReport[] = [];

	for (const step of steps) {
		const report = reportsById.get(readConcurrentStep(step)[1]);

		if (report !== undefined) reports.push(report);
	}

	return reports;
}

export function buildGateOutcome(input: {
	readonly steps: readonly StepReport[];
	readonly failures: readonly FailedStep[];
	readonly aborted: boolean;
	readonly totalDurationMs: number;
}) {
	if (input.aborted) {
		return {
			ok: false,
			reason: "aborted",
			exitCode: EXIT_CODES.aborted,
			totalDurationMs: input.totalDurationMs,
			steps: input.steps,
			failures: input.failures,
		} satisfies GateOutcome;
	}

	const [firstFailure, ...restFailures] = input.failures;

	if (firstFailure !== undefined) {
		return {
			ok: false,
			reason: "step-failed",
			exitCode: readStepOutcomeU1(firstFailure)[0],
			totalDurationMs: input.totalDurationMs,
			steps: input.steps,
			failures: [firstFailure, ...restFailures],
		} satisfies GateOutcome;
	}

	return {
		ok: true,
		exitCode: 0,
		totalDurationMs: input.totalDurationMs,
		steps: input.steps,
	} satisfies GateOutcome;
}

export function isConcurrentStep<TConcurrentId extends string, TExclusiveId extends string>(
	step: GateStep<TConcurrentId, TExclusiveId>,
): step is ConcurrentStep<TConcurrentId> {
	return readConcurrentStep(step)[0] === "concurrent";
}

export function isExclusiveStep<TConcurrentId extends string, TExclusiveId extends string>(
	step: GateStep<TConcurrentId, TExclusiveId>,
): step is ExclusiveStep<TExclusiveId> {
	return readConcurrentStep(step)[0] === "exclusive";
}

export function defaultNowNs() {
	return Bun.nanoseconds();
}

export function nsToMs(ns: number) {
	return ns <= 0 ? 0 : ns / 1_000_000;
}
