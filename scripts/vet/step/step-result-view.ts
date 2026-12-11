export function readStepOutcomeU0<T>(value: T) {
	const view = value as {
		readonly kind: T extends { kind?: infer V } ? V : never;
	};
	return [view.kind] as [typeof view.kind];
}
export function readStepOutcomeU1<T>(value: T) {
	const view = value as {
		readonly exitCode: T extends { exitCode?: infer V } ? V : never;
		readonly stdout: T extends { stdout?: infer V } ? V : never;
		readonly stderr: T extends { stderr?: infer V } ? V : never;
	};
	return [view.exitCode, view.stdout, view.stderr] as [
		typeof view.exitCode,
		typeof view.stdout,
		typeof view.stderr,
	];
}
export function readStepOutcomeU2<T>(value: T) {
	const view = value as {
		readonly stdout: T extends { stdout?: infer V } ? V : never;
		readonly stderr: T extends { stderr?: infer V } ? V : never;
	};
	return [view.stdout, view.stderr] as [typeof view.stdout, typeof view.stderr];
}
export function readStepReportI1<T>(value: T) {
	const view = value as {
		readonly status: T extends { status?: infer V } ? V : never;
		readonly durationMs: T extends { durationMs?: infer V } ? V : never;
	};
	return [view.status, view.durationMs] as [typeof view.status, typeof view.durationMs];
}
export function readStepIdentity<T>(value: T) {
	const view = value as {
		readonly id: T extends { id?: infer V } ? V : never;
		readonly label: T extends { label?: infer V } ? V : never;
	};
	return [view.id, view.label] as [typeof view.id, typeof view.label];
}
export function readStepRowStateI1<T>(value: T) {
	const view = value as {
		readonly status: T extends { status?: infer V } ? V : never;
		readonly startedAtNs: T extends { startedAtNs?: infer V } ? V : never;
		readonly durationMs: T extends { durationMs?: infer V } ? V : never;
	};
	return [view.status, view.startedAtNs, view.durationMs] as [
		typeof view.status,
		typeof view.startedAtNs,
		typeof view.durationMs,
	];
}
export function writeStepRowStateI1Status<T>(
	value: T,
	next: T extends { status?: infer V } ? V : never,
): void {
	(value as { status: T extends { status?: infer V } ? V : never }).status = next;
}
export function writeStepRowStateI1StartedAtNs<T>(
	value: T,
	next: T extends { startedAtNs?: infer V } ? V : never,
): void {
	(value as { startedAtNs: T extends { startedAtNs?: infer V } ? V : never }).startedAtNs = next;
}
export function writeStepRowStateI1DurationMs<T>(
	value: T,
	next: T extends { durationMs?: infer V } ? V : never,
): void {
	(value as { durationMs: T extends { durationMs?: infer V } ? V : never }).durationMs = next;
}
