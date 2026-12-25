export function readGateEvent<T>(value: T) {
	const view = value as {
		readonly type: T extends { type?: infer V } ? V : never;
		readonly steps: T extends { steps?: infer V } ? V : never;
		readonly kind: T extends { kind?: infer V } ? V : never;
		readonly status: T extends { status?: infer V } ? V : never;
		readonly durationMs: T extends { durationMs?: infer V } ? V : never;
		readonly outcome: T extends { outcome?: infer V } ? V : never;
	};

	return {
		type: view.type,
		steps: view.steps,
		kind: view.kind,
		status: view.status,
		durationMs: view.durationMs,
		outcome: view.outcome,
	};
}
