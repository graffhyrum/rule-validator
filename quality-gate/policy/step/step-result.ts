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

type StepResultStatus = StepOutcome["kind"];

type StepTerminalStatus = StepResultStatus | "skipped";

type StepStatus = "pending" | "running" | StepTerminalStatus;

type StepIdentity = {
	readonly id: string;
	readonly label: string;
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

export function projectStepResult(result: StepResult) {
	const report = {
		id: result.id,
		label: result.label,
		status: result.status,
		durationMs: result.durationMs,
	};

	if (result.status !== "failed") return { report, failure: undefined };

	return {
		report,
		failure: {
			id: result.id,
			label: result.label,
			exitCode: result.exitCode,
			stdout: result.stdout,
			stderr: result.stderr,
		},
	};
}

export function writeStepRowStateField<K extends "status" | "startedAtNs" | "durationMs">(
	value: object,
	field: K,
	next: K extends "status" ? StepStatus : number,
) {
	(value as Record<K, unknown>)[field] = next;
}
