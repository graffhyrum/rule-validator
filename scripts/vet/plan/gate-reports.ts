import { EXIT_CODES } from "../check/exit-status.ts";
import type { ConcurrentStep, ExclusiveStep, GateOutcome, GateStep } from "./gate-plan.ts";
import { readConcurrentStep } from "./gate-plan-view.ts";
import type { FailedStep, StepReport } from "../step/step-result.ts";
import { readStepOutcomeU1 } from "../step/step-result-view.ts";

export function collectOrderedReports(
	steps: readonly GateStep[],
	reportsById: ReadonlyMap<string, StepReport>,
): StepReport[] {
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
}): GateOutcome {
	if (input.aborted) {
		return {
			ok: false,
			reason: "aborted",
			exitCode: EXIT_CODES.aborted,
			totalDurationMs: input.totalDurationMs,
			steps: input.steps,
			failures: input.failures,
		};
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
		};
	}
	return {
		ok: true,
		exitCode: 0,
		totalDurationMs: input.totalDurationMs,
		steps: input.steps,
	};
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

export function defaultNowNs(): number {
	return Bun.nanoseconds();
}

export function nsToMs(ns: number): number {
	return ns <= 0 ? 0 : ns / 1_000_000;
}

export function noopEvent(): void {}
