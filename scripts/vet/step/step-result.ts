export type StepOutcome =
	| { readonly kind: "passed" }
	| {
			readonly kind: "failed";
			readonly exitCode: number;
			readonly stdout: string;
			readonly stderr: string;
	  }
	| {
			readonly kind: "cancelled";
			readonly stdout: string;
			readonly stderr: string;
	  };

export type StepResultStatus = StepOutcome["kind"];

export type StepTerminalStatus = StepResultStatus | "skipped";

export type StepStatus = "pending" | "running" | StepTerminalStatus;

export type StepIdentity = {
	readonly id: string;
	readonly label: string;
};

export type StepSummary = StepIdentity & {
	readonly kind: "concurrent" | "exclusive";
};

export type StepReport = StepIdentity & {
	readonly status: StepTerminalStatus;
	readonly durationMs: number;
};

export type FailedStep = StepIdentity &
	Pick<Extract<StepOutcome, { readonly kind: "failed" }>, "exitCode" | "stdout" | "stderr">;

export type StepResult =
	| (StepReport & { readonly status: Exclude<StepResultStatus, "failed"> })
	| (StepReport & {
			readonly status: "failed";
			readonly exitCode: number;
			readonly stdout: string;
			readonly stderr: string;
	  });

export type StepRowState = StepSummary & {
	status: StepStatus;
	startedAtNs?: number;
	durationMs?: number;
};

export function toStepReport(result: StepResult): StepReport {
	return {
		id: result.id,
		label: result.label,
		status: result.status,
		durationMs: result.durationMs,
	};
}

export function toFailedStep(result: StepResult): FailedStep | undefined {
	if (result.status !== "failed") return undefined;
	return {
		id: result.id,
		label: result.label,
		exitCode: result.exitCode,
		stdout: result.stdout,
		stderr: result.stderr,
	};
}
