// Shared types for `rule-validator doctor`.
export type FindingSeverity = "error" | "warning" | "info";

export interface DoctorFinding {
	/** fm-<subsystem>-<symptom> — stable, content-derived. */
	id: string;
	severity: FindingSeverity;
	title: string;
	/** file:line, key names, error messages — never generic prose. */
	evidence: Record<string, string>;
	remediation: {
		autoFixable: boolean;
		/** Exact command that resolves the finding. */
		command?: string;
		hint?: string;
	};
}

export interface DetectorContext {
	/** Absolute cwd the doctor was invoked in. */
	readonly cwd: string;
	/** Resolved git repo root, or null outside a repo / when git is absent. */
	readonly repoRoot: string | null;
	/** False when `.doctor/` artifacts cannot be persisted this run. */
	readonly artifactPersistence: boolean;
	/** Precomputed config discovery/validation; detectors never re-read it. */
	readonly configState: ConfigState;
}

export type ConfigState =
	| { kind: "absent" }
	| {
			kind: "ok";
			config: import("../../support/config/config.ts").ProjectConfig;
			configPath: string;
	  }
	| { kind: "malformed"; configPath: string; error: string }
	| { kind: "invalid"; configPath: string; summary: string };

export interface DetectorDescriptor {
	readonly id: string;
	readonly description: string;
	/** True for detectors cheap enough for `--quick`. */
	readonly quick: boolean;
	readonly detect: (ctx: DetectorContext) => Promise<DoctorFinding[]>;
}

export interface DoctorAction {
	path: string;
	/** "create" | "append" — the only ops pass 1 supports. */
	op: string;
	beforeHash: string | null;
	afterHash: string;
	timestamp: string;
	existed: boolean;
}

export interface DoctorReport {
	schema_version: string;
	tool: "rule-validator";
	tool_version: string;
	doctor_version: string;
	contract_version: string;
	run_id: string;
	started_at: string;
	exit_code: number;
	artifact_persistence: boolean;
	repo_root: string | null;
	findings: DoctorFinding[];
	actions: DoctorAction[];
	summary: {
		errors: number;
		warnings: number;
		infos: number;
		actions_taken: number;
		/** Set when a fix was requested but could not be applied (kept inside summary for schema stability). */
		fix_failure?: string;
	};
}

export function readInvalidConfig(state: ConfigState) {
	if (state.kind !== "invalid") return undefined;
	return [state.configPath, state.summary] as const;
}
export function readMalformedConfig(state: ConfigState) {
	if (state.kind !== "malformed") return undefined;
	return [state.configPath, state.error] as const;
}
