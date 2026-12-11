export function readDetectorContext<T>(value: T) {
	const view = value as {
		readonly cwd: T extends { cwd?: infer V } ? V : never;
		readonly repoRoot: T extends { repoRoot?: infer V } ? V : never;
		readonly artifactPersistence: T extends { artifactPersistence?: infer V } ? V : never;
		readonly configState: T extends { configState?: infer V } ? V : never;
	};
	return [view.cwd, view.repoRoot, view.artifactPersistence, view.configState] as [
		typeof view.cwd,
		typeof view.repoRoot,
		typeof view.artifactPersistence,
		typeof view.configState,
	];
}
export function readConfigStateU0<T>(value: T) {
	const view = value as {
		readonly kind: T extends { kind?: infer V } ? V : never;
	};
	return [view.kind] as [typeof view.kind];
}
export function readConfigStateU1<T>(value: T) {
	const view = value as {
		readonly config: T extends { config?: infer V } ? V : never;
		readonly configPath: T extends { configPath?: infer V } ? V : never;
	};
	return [view.config, view.configPath] as [typeof view.config, typeof view.configPath];
}
export function readDoctorReport<T>(value: T) {
	const view = value as {
		readonly run_id: T extends { run_id?: infer V } ? V : never;
		readonly exit_code: T extends { exit_code?: infer V } ? V : never;
		readonly findings: T extends { findings?: infer V } ? V : never;
		readonly summary: T extends { summary?: infer V } ? V : never;
	};
	return [view.run_id, view.exit_code, view.findings, view.summary] as [
		typeof view.run_id,
		typeof view.exit_code,
		typeof view.findings,
		typeof view.summary,
	];
}
export function readDoctorReportSummary<T>(value: T) {
	const view = value as {
		readonly errors: T extends { errors?: infer V } ? V : never;
		readonly warnings: T extends { warnings?: infer V } ? V : never;
		readonly actions_taken: T extends { actions_taken?: infer V } ? V : never;
	};
	return [view.errors, view.warnings, view.actions_taken] as [
		typeof view.errors,
		typeof view.warnings,
		typeof view.actions_taken,
	];
}
export function readDoctorFinding<T>(value: T) {
	const view = value as {
		readonly id: T extends { id?: infer V } ? V : never;
		readonly severity: T extends { severity?: infer V } ? V : never;
		readonly title: T extends { title?: infer V } ? V : never;
		readonly evidence: T extends { evidence?: infer V } ? V : never;
		readonly remediation: T extends { remediation?: infer V } ? V : never;
	};
	return [view.id, view.severity, view.title, view.evidence, view.remediation] as [
		typeof view.id,
		typeof view.severity,
		typeof view.title,
		typeof view.evidence,
		typeof view.remediation,
	];
}
export function readDoctorFindingRemediation<T>(value: T) {
	const view = value as {
		readonly autoFixable: T extends { autoFixable?: infer V } ? V : never;
		readonly command: T extends { command?: infer V } ? V : never;
		readonly hint: T extends { hint?: infer V } ? V : never;
	};
	return [view.autoFixable, view.command, view.hint] as [
		typeof view.autoFixable,
		typeof view.command,
		typeof view.hint,
	];
}
export function readDetectorDescriptor<T>(value: T) {
	const view = value as {
		readonly id: T extends { id?: infer V } ? V : never;
		readonly quick: T extends { quick?: infer V } ? V : never;
		readonly detect: T extends { detect?: infer V } ? V : never;
	};
	return [view.id, view.quick, view.detect] as [
		typeof view.id,
		typeof view.quick,
		typeof view.detect,
	];
}
export function readDoctorAction<T>(value: T) {
	const view = value as {
		readonly beforeHash: T extends { beforeHash?: infer V } ? V : never;
		readonly afterHash: T extends { afterHash?: infer V } ? V : never;
	};
	return [view.beforeHash, view.afterHash] as [typeof view.beforeHash, typeof view.afterHash];
}
export function writeDoctorReportExitCode<T>(
	value: T,
	next: T extends { exit_code?: infer V } ? V : never,
): void {
	(value as { exit_code: T extends { exit_code?: infer V } ? V : never }).exit_code = next;
}
