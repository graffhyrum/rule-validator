export function readStepOutcome<T>(value: T) {
	const view = value as {
		readonly kind: T extends { kind?: infer V } ? V : never;
		readonly exitCode: T extends { exitCode?: infer V } ? V : never;
		readonly stdout: T extends { stdout?: infer V } ? V : never;
		readonly stderr: T extends { stderr?: infer V } ? V : never;
	};

	return {
		kind: view.kind,
		exitCode: view.exitCode,
		stdout: view.stdout,
		stderr: view.stderr,
	};
}

export function readStepIdentity<T>(value: T) {
	const view = value as {
		readonly id: T extends { id?: infer V } ? V : never;
		readonly label: T extends { label?: infer V } ? V : never;
	};

	return {
		id: view.id,
		label: view.label,
	};
}

export function readStepReport<T>(value: T) {
	const view = value as {
		readonly status: T extends { status?: infer V } ? V : never;
		readonly durationMs: T extends { durationMs?: infer V } ? V : never;
	};

	return {
		status: view.status,
		durationMs: view.durationMs,
	};
}

export function readStepRowState<T>(value: T) {
	const view = value as {
		readonly status: T extends { status?: infer V } ? V : never;
		readonly startedAtNs: T extends { startedAtNs?: infer V } ? V : never;
		readonly durationMs: T extends { durationMs?: infer V } ? V : never;
	};

	return {
		status: view.status,
		startedAtNs: view.startedAtNs,
		durationMs: view.durationMs,
	};
}
