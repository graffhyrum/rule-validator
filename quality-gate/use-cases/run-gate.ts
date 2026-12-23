import { EXIT_CODES } from "../policy/exit-status.ts";
import {
	validateStepGraph,
	type ConcurrentStep,
	type ExclusiveStep,
	type GateEvent,
	type GateOutcome,
	type GateStep,
} from "../policy/plan.ts";
import { readGateStep, readPlanValidation } from "../policy/plan-view.ts";
import {
	projectStepResult,
	type FailedStep,
	type StepReport,
	type StepResult,
} from "../policy/step/step-result.ts";
import { readStepIdentity, readStepReport } from "../policy/step/step-result-view.ts";
import {
	buildGateOutcome,
	collectOrderedReports,
	isConcurrentStep,
	isExclusiveStep,
	runSingleStep,
} from "../adapters/reporting/gate-reports.ts";
import { defaultNowNs, nsToMs } from "../adapters/process/time.ts";

type PlanValidationResult = { readonly ok: true } | { readonly ok: false; readonly error: string };

export type RunGateOptions = {
	readonly signal?: AbortSignal;
	readonly onEvent?: (event: GateEvent) => void;
	readonly nowNs?: () => number;
};

type PhaseContext = {
	readonly externalSignal: AbortSignal | undefined;
	readonly nowNs: () => number;
	readonly emit: (event: GateEvent) => void;
	readonly reportsById: Map<string, StepReport>;
	readonly failures: FailedStep[];
};

export async function runGate<TConcurrentId extends string, TExclusiveId extends string>(
	steps: readonly GateStep<TConcurrentId, TExclusiveId>[],
	options: RunGateOptions = {},
) {
	const emit = options.onEvent ?? noopEvent;
	const nowNs = options.nowNs ?? defaultNowNs;

	const validation: PlanValidationResult = validateStepGraph(steps);

	if (!readPlanValidation(validation).ok) {
		const invalidOutcome: GateOutcome = {
			ok: false,
			reason: "invalid-plan",
			exitCode: EXIT_CODES.invalidPlan,
			totalDurationMs: 0,
			steps: [],
			failures: [],
			planError: readPlanValidation(validation).error,
		};

		emit({ type: "gate:finished", outcome: invalidOutcome });

		return invalidOutcome;
	}

	const gateStartNs = nowNs();

	emit({
		type: "gate:started",
		steps: steps.map(({ id, label, kind }) => ({ id, label, kind })),
	});

	const ctx: PhaseContext = {
		externalSignal: options.signal,
		nowNs,
		emit,
		reportsById: new Map<string, StepReport>(),
		failures: [],
	};

	const concurrentSteps = steps.filter(isConcurrentStep);
	const exclusiveSteps = steps.filter(isExclusiveStep);

	await runConcurrentPhase(concurrentSteps, ctx);

	markUnstartedSkipped(concurrentSteps, ctx);

	if (ctx.failures.length === 0 && !(options.signal?.aborted ?? false)) {
		await runExclusivePhase(exclusiveSteps, ctx);
	} else {
		markUnstartedSkipped(exclusiveSteps, ctx);
	}

	const orderedReports = collectOrderedReports(steps, ctx.reportsById);
	const totalDurationMs = nsToMs(nowNs() - gateStartNs);

	const outcome: GateOutcome = buildGateOutcome({
		steps: orderedReports,
		failures: ctx.failures,
		aborted: options.signal?.aborted ?? false,
		totalDurationMs,
	});

	emit({ type: "gate:finished", outcome });

	return outcome;
}

async function runConcurrentPhase<TConcurrentId extends string>(
	concurrentSteps: readonly ConcurrentStep<TConcurrentId>[],
	ctx: PhaseContext,
) {
	if (concurrentSteps.length === 0) return;

	const phaseController = new AbortController();

	const onExternalAbort = () => {
		phaseController.abort();
	};

	if (ctx.externalSignal?.aborted) {
		phaseController.abort();
	} else {
		ctx.externalSignal?.addEventListener("abort", onExternalAbort, {
			once: true,
		});
	}

	const completed = new Set<string>();
	const started = new Set<string>();
	const inFlight = new Set<Promise<void>>();
	let stopScheduling = phaseController.signal.aborted;

	const scheduleReady = () => {
		if (stopScheduling || phaseController.signal.aborted) return;

		for (const step of concurrentSteps) {
			const gateStep = readGateStep(step);

			if (started.has(gateStep.id)) continue;

			if (!gateStep.after.every((dep) => completed.has(dep))) continue;

			started.add(gateStep.id);

			ctx.emit({
				type: "step:started",
				id: gateStep.id,
				label: gateStep.label,
				kind: "concurrent",
			});

			const task = runSingleStep(step, phaseController.signal, ctx.nowNs)
				.then((result) => {
					recordStepResult(ctx, result);

					if (readStepReport(result).status === "failed") {
						stopScheduling = true;

						phaseController.abort();
					} else if (readStepReport(result).status === "passed") {
						completed.add(gateStep.id);

						scheduleReady();
					} else {
						stopScheduling = true;
					}
				})
				.finally(() => {
					inFlight.delete(task);
				});

			inFlight.add(task);
		}
	};

	const drainInFlight = async (): Promise<void> => {
		if (inFlight.size === 0) return;

		await Promise.allSettled(inFlight);

		await drainInFlight();
	};

	scheduleReady();

	await drainInFlight();

	ctx.externalSignal?.removeEventListener("abort", onExternalAbort);
}

async function runExclusivePhase<TExclusiveId extends string>(
	exclusiveSteps: readonly ExclusiveStep<TExclusiveId>[],
	ctx: PhaseContext,
) {
	const fallbackController = new AbortController();
	const signal = ctx.externalSignal ?? fallbackController.signal;
	let halted = false;

	const runNext = async (steps: readonly ExclusiveStep<TExclusiveId>[]): Promise<void> => {
		const [step, ...remaining] = steps;

		if (step === undefined) return;

		if (halted || signal.aborted) {
			markStepSkipped(ctx, step);
		} else {
			const gateStep = readGateStep(step);

			ctx.emit({
				type: "step:started",
				id: gateStep.id,
				label: gateStep.label,
				kind: "exclusive",
			});

			const result = await runSingleStep(step, signal, ctx.nowNs);

			recordStepResult(ctx, result);

			if (readStepReport(result).status !== "passed") {
				halted = true;
			}
		}

		await runNext(remaining);
	};

	await runNext(exclusiveSteps);
}

function recordStepResult(ctx: PhaseContext, result: StepResult) {
	const projected = projectStepResult(result);

	ctx.reportsById.set(readStepIdentity(result).id, projected.report);

	ctx.emit({
		type: "step:finished",
		id: readStepIdentity(result).id,
		label: readStepIdentity(result).label,
		status: readStepReport(result).status,
		durationMs: readStepReport(result).durationMs,
	});

	if (projected.failure !== undefined) {
		ctx.failures.push(projected.failure);
	}
}

function markUnstartedSkipped(steps: readonly GateStep[], ctx: PhaseContext) {
	for (const step of steps) {
		if (!ctx.reportsById.has(readGateStep(step).id)) {
			markStepSkipped(ctx, step);
		}
	}
}

function markStepSkipped(ctx: PhaseContext, step: GateStep) {
	const gateStep = readGateStep(step);

	ctx.reportsById.set(gateStep.id, {
		id: gateStep.id,
		label: gateStep.label,
		status: "skipped",
		durationMs: 0,
	});

	ctx.emit({
		type: "step:skipped",
		id: gateStep.id,
		label: gateStep.label,
	});
}

function noopEvent() {}
