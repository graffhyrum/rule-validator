export function readPlanValidationResultU0<T>(value: T) {
	const view = value as {
		readonly ok: T extends { ok?: infer V } ? V : never;
	};

	return [view.ok] as [typeof view.ok];
}

export function readPlanValidationResultU1<T>(value: T) {
	const view = value as {
		readonly error: T extends { error?: infer V } ? V : never;
	};

	return [view.error] as [typeof view.error];
}

export function readConcurrentStep<T>(value: T) {
	const view = value as {
		readonly kind: T extends { kind?: infer V } ? V : never;
		readonly id: T extends { id?: infer V } ? V : never;
		readonly label: T extends { label?: infer V } ? V : never;
		readonly after: T extends { after?: infer V } ? V : never;
		readonly run: T extends { run?: infer V } ? V : never;
	};

	return [view.kind, view.id, view.label, view.after, view.run] as [
		typeof view.kind,
		typeof view.id,
		typeof view.label,
		typeof view.after,
		typeof view.run,
	];
}

export function readExclusiveStep<T>(value: T) {
	const view = value as {
		readonly id: T extends { id?: infer V } ? V : never;
		readonly label: T extends { label?: infer V } ? V : never;
	};

	return [view.id, view.label] as [typeof view.id, typeof view.label];
}

export function readGateOutcomeU0<T>(value: T) {
	const view = value as {
		readonly ok: T extends { ok?: infer V } ? V : never;
		readonly exitCode: T extends { exitCode?: infer V } ? V : never;
		readonly totalDurationMs: T extends { totalDurationMs?: infer V } ? V : never;
		readonly steps: T extends { steps?: infer V } ? V : never;
	};

	return [view.ok, view.exitCode, view.totalDurationMs, view.steps] as [
		typeof view.ok,
		typeof view.exitCode,
		typeof view.totalDurationMs,
		typeof view.steps,
	];
}

export function readGateOutcomeU1I1<T>(value: T) {
	const view = value as {
		readonly reason: T extends { reason?: infer V } ? V : never;
	};

	return [view.reason] as [typeof view.reason];
}

export function readGateOutcomeU3I1<T>(value: T) {
	const view = value as {
		readonly planError: T extends { planError?: infer V } ? V : never;
	};

	return [view.planError] as [typeof view.planError];
}

export function readGateFailureBase<T>(value: T) {
	const view = value as {
		readonly exitCode: T extends { exitCode?: infer V } ? V : never;
		readonly failures: T extends { failures?: infer V } ? V : never;
	};

	return [view.exitCode, view.failures] as [typeof view.exitCode, typeof view.failures];
}
