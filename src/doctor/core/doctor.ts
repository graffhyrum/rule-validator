// `rule-validator doctor` orchestration: context discovery, detectors, fix
// execution through mutate(), report emission, exit-code contract.
import type { RunContext } from "../run/run-artifact.ts";
import type { ConfigState, DoctorAction } from "./types.ts";
import { diagnose } from "./doctor-print.ts";

export { discoverGit } from "../io/doctor-git.ts";

export interface DoctorOptions {
	fix?: boolean;
	dryRun?: boolean;
	json?: boolean;
	robot?: boolean;
	quick?: boolean;
	/** Suppresses all report output (used by `health`, which prints its own one-liner). */
	silent?: boolean;
	/** Skip writing .doctor artifacts for this run (health path). */
	skipArtifactWrites?: boolean;
	/** Working directory override (defaults to process.cwd(); primarily for tests). */
	cwd?: string;
	only?: string;
	explain?: string;
	robotTriage?: boolean;
}
export interface ContextParts {
	cwd: string;
	repoRoot: string | null;
	configState: ConfigState;
	run: RunContext;
}
export interface FixOutcome {
	actions: DoctorAction[];
	actionsPlanned: string[];
	failure?: string;
	dryRunNotice?: boolean;
	lockLost?: boolean;
	/** True when at least one fix ran — callers re-detect to see post-fix state. */
	redetect: boolean;
}
export async function runDoctorDiagnose(options: DoctorOptions): Promise<number> {
	return diagnose(options);
}
