import { EXIT_CODES } from "../check/exit-status.ts";
import {
	validateStepGraph,
	type ConcurrentStep,
	type ExclusiveStep,
	type GateEvent,
	type GateOutcome,
	type GateStep,
} from "./gate-plan.ts";
import {
	toFailedStep,
	toStepReport,
	type FailedStep,
	type StepOutcome,
	type StepReport,
	type StepResult,
} from "../step/step-result.ts";
import {
	readConcurrentStep,
	readExclusiveStep,
	readPlanValidationResultU0,
	readPlanValidationResultU1,
} from "./gate-plan-view.ts";
import {
	readStepIdentity,
	readStepOutcomeU0,
	readStepOutcomeU1,
	readStepReportI1,
} from "../step/step-result-view.ts";
import {
	buildGateOutcome,
	collectOrderedReports,
	defaultNowNs,
	isConcurrentStep,
	isExclusiveStep,
	noopEvent,
	nsToMs,
} from "./gate-reports.ts";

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
): Promise<GateOutcome> {
	const emit = options.onEvent ?? noopEvent;
	const nowNs = options.nowNs ?? defaultNowNs;

	const validation = validateStepGraph(steps);
	if (!readPlanValidationResultU0(validation)[0]) {
		const invalidOutcome: GateOutcome = {
			ok: false,
			reason: "invalid-plan",
			exitCode: EXIT_CODES.invalidPlan,
			totalDurationMs: 0,
			steps: [],
			failures: [],
			planError: readPlanValidationResultU1(validation)[0],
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
	const outcome = buildGateOutcome({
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
): Promise<void> {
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
			if (started.has(readConcurrentStep(step)[1])) continue;
			if (!readConcurrentStep(step)[3].every((dep) => completed.has(dep))) continue;

			started.add(readConcurrentStep(step)[1]);
			ctx.emit({
				type: "step:started",
				id: readConcurrentStep(step)[1],
				label: readConcurrentStep(step)[2],
				kind: "concurrent",
			});

			const task = runSingleStep(step, phaseController.signal, ctx.nowNs)
				.then((result) => {
					recordStepResult(ctx, result);
					if (readStepReportI1(result)[0] === "failed") {
						stopScheduling = true;
						phaseController.abort();
					} else if (readStepReportI1(result)[0] === "passed") {
						completed.add(readConcurrentStep(step)[1]);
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

	scheduleReady();
	while (inFlight.size > 0) {
		await Promise.allSettled(inFlight);
	}

	ctx.externalSignal?.removeEventListener("abort", onExternalAbort);
}

async function runExclusivePhase<TExclusiveId extends string>(
	exclusiveSteps: readonly ExclusiveStep<TExclusiveId>[],
	ctx: PhaseContext,
): Promise<void> {
	const fallbackController = new AbortController();
	const signal = ctx.externalSignal ?? fallbackController.signal;
	let halted = false;

	for (const step of exclusiveSteps) {
		if (halted || signal.aborted) {
			markStepSkipped(ctx, step);
			continue;
		}
		ctx.emit({
			type: "step:started",
			id: readExclusiveStep(step)[0],
			label: readExclusiveStep(step)[1],
			kind: "exclusive",
		});

		const result = await runSingleStep(step, signal, ctx.nowNs);
		recordStepResult(ctx, result);
		if (readStepReportI1(result)[0] !== "passed") {
			halted = true;
		}
	}
}

async function runSingleStep(
	step: GateStep,
	signal: AbortSignal,
	nowNs: () => number,
): Promise<StepResult> {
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
			};
		case "cancelled":
			return {
				id: readConcurrentStep(step)[1],
				label: readConcurrentStep(step)[2],
				status: "cancelled",
				durationMs,
			};
		case "failed":
			return {
				id: readConcurrentStep(step)[1],
				label: readConcurrentStep(step)[2],
				status: "failed",
				durationMs,
				exitCode: readStepOutcomeU1(outcome)[0],
				stdout: readStepOutcomeU1(outcome)[1],
				stderr: readStepOutcomeU1(outcome)[2],
			};
		default: {
			const missed: never = kind;
			throw new Error(`unexpected outcome ${String(missed)}`);
		}
	}
}

function recordStepResult(ctx: PhaseContext, result: StepResult): void {
	ctx.reportsById.set(readStepIdentity(result)[0], toStepReport(result));
	ctx.emit({
		type: "step:finished",
		id: readStepIdentity(result)[0],
		label: readStepIdentity(result)[1],
		status: readStepReportI1(result)[0],
		durationMs: readStepReportI1(result)[1],
	});
	const failure = toFailedStep(result);
	if (failure !== undefined) {
		ctx.failures.push(failure);
	}
}

function markUnstartedSkipped(steps: readonly GateStep[], ctx: PhaseContext): void {
	for (const step of steps) {
		if (!ctx.reportsById.has(readConcurrentStep(step)[1])) {
			markStepSkipped(ctx, step);
		}
	}
}

function markStepSkipped(ctx: PhaseContext, step: GateStep): void {
	ctx.reportsById.set(readConcurrentStep(step)[1], {
		id: readConcurrentStep(step)[1],
		label: readConcurrentStep(step)[2],
		status: "skipped",
		durationMs: 0,
	});
	ctx.emit({
		type: "step:skipped",
		id: readConcurrentStep(step)[1],
		label: readConcurrentStep(step)[2],
	});
}
