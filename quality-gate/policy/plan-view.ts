export function readGateStep<T>(value: T) {
	const view = value as {
		readonly kind: T extends { kind?: infer V } ? V : never;
		readonly id: T extends { id?: infer V } ? V : never;
		readonly label: T extends { label?: infer V } ? V : never;
		readonly after: T extends { after?: infer V } ? V : never;
		readonly run: T extends { run?: infer V } ? V : never;
	};

	return {
		kind: view.kind,
		id: view.id,
		label: view.label,
		after: view.after,
		run: view.run,
	};
}

export function readPlanValidation<T>(value: T) {
	const view = value as {
		readonly ok: T extends { ok?: infer V } ? V : never;
		readonly error: T extends { error?: infer V } ? V : never;
	};

	return {
		ok: view.ok,
		error: view.error,
	};
}

export function readGateOutcome<T>(value: T) {
	const view = value as {
		readonly ok: T extends { ok?: infer V } ? V : never;
		readonly exitCode: T extends { exitCode?: infer V } ? V : never;
		readonly totalDurationMs: T extends { totalDurationMs?: infer V } ? V : never;
		readonly steps: T extends { steps?: infer V } ? V : never;
	};

	return {
		ok: view.ok,
		exitCode: view.exitCode,
		totalDurationMs: view.totalDurationMs,
		steps: view.steps,
	};
}

export function readFailure<T>(value: T) {
	const view = value as {
		readonly reason: T extends { reason?: infer V } ? V : never;
		readonly exitCode: T extends { exitCode?: infer V } ? V : never;
		readonly failures: T extends { failures?: infer V } ? V : never;
		readonly planError: T extends { planError?: infer V } ? V : never;
	};

	return {
		reason: view.reason,
		exitCode: view.exitCode,
		failures: view.failures,
		planError: view.planError,
	};
}
