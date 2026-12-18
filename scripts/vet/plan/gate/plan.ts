import type { FailedStep, StepOutcome, StepReport } from "../../step/step-result.ts";

type StepAction = (signal: AbortSignal) => Promise<StepOutcome>;

type StepIdentity = { readonly id: string; readonly label: string };

type StepSummary = StepIdentity & { readonly kind: "concurrent" | "exclusive" };

type StepTerminalStatus = StepOutcome["kind"] | "skipped";

export type ConcurrentStep<TConcurrentId extends string = string> = {
	readonly kind: "concurrent";
	readonly id: TConcurrentId;
	readonly label: string;
	readonly after: readonly NoInfer<TConcurrentId>[];
	readonly run: StepAction;
};

export type ExclusiveStep<TExclusiveId extends string = string> = {
	readonly kind: "exclusive";
	readonly id: TExclusiveId;
	readonly label: string;
	readonly run: StepAction;
};

export type GateStep<TConcurrentId extends string = string, TExclusiveId extends string = string> =
	| ConcurrentStep<TConcurrentId>
	| ExclusiveStep<TExclusiveId>;

type GateFailureBase = {
	readonly ok: false;
	readonly exitCode: number;
	readonly totalDurationMs: number;
	readonly steps: readonly StepReport[];
	readonly failures: readonly FailedStep[];
};

export type GateOutcome =
	| {
			readonly ok: true;
			readonly exitCode: 0;
			readonly totalDurationMs: number;
			readonly steps: readonly StepReport[];
	  }
	| (GateFailureBase & {
			readonly reason: "step-failed";
			readonly failures: readonly [FailedStep, ...FailedStep[]];
	  })
	| (GateFailureBase & { readonly reason: "aborted" })
	| (GateFailureBase & {
			readonly reason: "invalid-plan";
			readonly planError: string;
	  });

export type GateEvent =
	| { readonly type: "gate:started"; readonly steps: readonly StepSummary[] }
	| (StepIdentity & {
			readonly type: "step:started";
			readonly kind: StepSummary["kind"];
	  })
	| (StepIdentity & {
			readonly type: "step:finished";
			readonly status: Exclude<StepTerminalStatus, "skipped">;
			readonly durationMs: number;
	  })
	| (StepIdentity & { readonly type: "step:skipped" })
	| { readonly type: "gate:finished"; readonly outcome: GateOutcome };

type PlanValidationResult = { readonly ok: true } | { readonly ok: false; readonly error: string };

export function validateStepGraph<TConcurrentId extends string, TExclusiveId extends string>(
	steps: readonly GateStep<TConcurrentId, TExclusiveId>[],
) {
	if (steps.length === 0) {
		return {
			ok: false,
			error: "gate plan must contain at least one step",
		} satisfies PlanValidationResult;
	}

	const seenIds = new Set<string>();
	const concurrentIds = new Set<string>();
	const concurrentSteps: ConcurrentStep<TConcurrentId>[] = [];

	for (const step of steps) {
		if (step.id.length === 0) {
			return { ok: false, error: "step id must not be empty" } satisfies PlanValidationResult;
		}

		if (seenIds.has(step.id)) {
			return { ok: false, error: `duplicate step id "${step.id}"` } satisfies PlanValidationResult;
		}

		seenIds.add(step.id);

		if (step.kind === "concurrent") {
			concurrentIds.add(step.id);

			concurrentSteps.push(step);
		}
	}

	const depError = validateDependencies(concurrentSteps, concurrentIds);

	if (depError !== undefined) {
		return { ok: false, error: depError } satisfies PlanValidationResult;
	}

	if (hasDependencyCycle(concurrentSteps)) {
		return {
			ok: false,
			error: "cycle detected in step dependencies",
		} satisfies PlanValidationResult;
	}

	return { ok: true } satisfies PlanValidationResult;
}

function validateDependencies<TConcurrentId extends string>(
	concurrentSteps: readonly ConcurrentStep<TConcurrentId>[],
	concurrentIds: ReadonlySet<string>,
) {
	for (const step of concurrentSteps) {
		for (const dep of step.after) {
			if (dep === step.id) {
				return `step "${step.id}" cannot depend on itself`;
			}

			if (!concurrentIds.has(dep)) {
				return `concurrent step "${step.id}" depends on unknown or non-concurrent step "${dep}"`;
			}
		}
	}

	return undefined;
}

function hasDependencyCycle<TConcurrentId extends string>(
	concurrentSteps: readonly ConcurrentStep<TConcurrentId>[],
) {
	const inDegree = new Map<string, number>();
	const dependents = new Map<string, string[]>();

	for (const step of concurrentSteps) {
		const uniqueDeps = new Set<string>(step.after);

		inDegree.set(step.id, uniqueDeps.size);

		for (const dep of uniqueDeps) {
			const list = dependents.get(dep) ?? [];

			list.push(step.id);

			dependents.set(dep, list);
		}
	}

	const queue: string[] = [];

	for (const [id, degree] of inDegree) {
		if (degree === 0) queue.push(id);
	}

	let visited = 0;
	let head = 0;

	while (head < queue.length) {
		const current = queue[head];

		head += 1;

		if (current === undefined) continue;

		visited += 1;

		for (const nextId of dependents.get(current) ?? []) {
			const nextDegree = (inDegree.get(nextId) ?? 0) - 1;

			inDegree.set(nextId, nextDegree);

			if (nextDegree === 0) queue.push(nextId);
		}
	}

	return visited !== concurrentSteps.length;
}
