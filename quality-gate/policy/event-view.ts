export function readGateEventU0<T>(value: T) {
	const view = value as {
		readonly type: T extends { type?: infer V } ? V : never;
		readonly steps: T extends { steps?: infer V } ? V : never;
	};

	return [view.type, view.steps] as [typeof view.type, typeof view.steps];
}

export function readGateEventU1I1<T>(value: T) {
	const view = value as {
		readonly kind: T extends { kind?: infer V } ? V : never;
	};

	return [view.kind] as [typeof view.kind];
}

export function readGateEventU2I1<T>(value: T) {
	const view = value as {
		readonly status: T extends { status?: infer V } ? V : never;
		readonly durationMs: T extends { durationMs?: infer V } ? V : never;
	};

	return [view.status, view.durationMs] as [typeof view.status, typeof view.durationMs];
}

export function readGateEventU4<T>(value: T) {
	const view = value as {
		readonly outcome: T extends { outcome?: infer V } ? V : never;
	};

	return [view.outcome] as [typeof view.outcome];
}
