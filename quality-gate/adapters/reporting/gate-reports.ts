import { EXIT_CODES } from "../../policy/exit-status.ts";
import type { ConcurrentStep, ExclusiveStep, GateOutcome, GateStep } from "../../policy/plan.ts";
import { readConcurrentStep } from "../../policy/plan-view.ts";
import type {
	FailedStep,
	StepOutcome,
	StepReport,
	StepResult,
} from "../../policy/step/step-result.ts";
import { readStepOutcome } from "../../policy/step/step-result-view.ts";

export async function runSingleStep(step: GateStep, signal: AbortSignal, nowNs: () => number) {
	const startNs = nowNs();
	let outcome: StepOutcome;

	try {
		outcome = await readConcurrentStep(step).run(signal);
	} catch (err) {
		outcome = {
			kind: "failed",
			exitCode: EXIT_CODES.unexpectedError,
			stdout: "",
			stderr: `${err instanceof Error ? err.message : String(err)}\n`,
		};
	}

	const durationMs = nsToMs(nowNs() - startNs);

	const kind = readStepOutcome(outcome).kind;

	switch (kind) {
		case "passed":
			return {
				id: readConcurrentStep(step).id,
				label: readConcurrentStep(step).label,
				status: "passed",
				durationMs,
			} satisfies StepResult;
		case "cancelled":
			return {
				id: readConcurrentStep(step).id,
				label: readConcurrentStep(step).label,
				status: "cancelled",
				durationMs,
			} satisfies StepResult;
		case "failed":
			return {
				id: readConcurrentStep(step).id,
				label: readConcurrentStep(step).label,
				status: "failed",
				durationMs,
				exitCode: readStepOutcome(outcome).exitCode,
				stdout: readStepOutcome(outcome).stdout,
				stderr: readStepOutcome(outcome).stderr,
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
		const report = reportsById.get(readConcurrentStep(step).id);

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
			exitCode: readStepOutcome(firstFailure).exitCode,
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
	return readConcurrentStep(step).kind === "concurrent";
}

export function isExclusiveStep<TConcurrentId extends string, TExclusiveId extends string>(
	step: GateStep<TConcurrentId, TExclusiveId>,
): step is ExclusiveStep<TExclusiveId> {
	return readConcurrentStep(step).kind === "exclusive";
}

export function nsToMs(ns: number) {
	return ns <= 0 ? 0 : ns / 1_000_000;
}
