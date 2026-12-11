import { discoverGit } from "../io/doctor-git.ts";
import packageJson from "../../../package.json";
import {
	findProjectConfigPath,
	validateProjectConfig,
	readProjectConfigValidationU0,
	readProjectConfigValidationU1,
} from "../../support/config/config.ts";
import { DETECTORS } from "../detect/detectors.ts";
import { DOCTOR_CONTRACT_VERSION, DOCTOR_VERSION } from "./exit.ts";
import type {
	ConfigState,
	DetectorContext,
	DetectorDescriptor,
	DoctorAction,
	DoctorFinding,
	DoctorReport,
} from "./types.ts";
import {
	createRunContext,
	writeReport,
	type RunContext,
	readRunContext,
} from "../run/run-artifact.ts";
import { fixGitignoreDoctorDir, readFixOutcome } from "../detect/fixers.ts";
import { acquireLock, releaseLock, readLockResult } from "../run/lock.ts";
import { MutateError } from "../run/mutate.ts";
import {
	readDetectorContext,
	readDetectorDescriptor,
	readDoctorFinding,
	readDoctorFindingRemediation,
	readDoctorReport,
	writeDoctorReportExitCode,
} from "./types-view.ts";
import type { ContextParts, DoctorOptions, FixOutcome } from "./doctor.ts";
import { computeExitCode, doctorIo, printExplanation, reportAndExit } from "./doctor-io-view.ts";

const {
	readContextParts,
	readDoctorOptions,
	readFixOutcomeState,
	writeFixDryRunNotice,
	writeFixFailure,
	writeFixLockLost,
	writeFixRedetect,
} = doctorIo;

export async function diagnose(options: DoctorOptions): Promise<number> {
	const opts = readDoctorOptions(options);
	const cwd = opts[8] ?? process.cwd();
	const { gitSha, repoRoot } = await discoverGit(cwd);
	const configState = await loadConfigState(cwd);
	const run = await createRunContext(cwd, gitSha, {
		skipRunDir: opts[7] === true || opts[6] !== undefined,
	});
	const ctx = buildContext({ cwd, repoRoot, configState, run });
	const findings = await runDetectors(ctx, options);
	if (opts[6] !== undefined) return printExplanation(findings, opts[6], options);
	const fixOutcome = await maybeApplyFixes({ run, ctx, options, findings });
	const state = readFixOutcomeState(fixOutcome);
	const finalFindings = state[5] ? await runDetectors(ctx, options) : findings;
	const report = buildReport({
		run,
		findings: finalFindings,
		actions: state[0],
		failure: state[2],
		repoRoot,
	});
	writeDoctorReportExitCode(report, computeExitCode(report, options, fixOutcome));
	if (!opts[7]) await writeReport(run, report);
	reportAndExit(report, options, fixOutcome);
	return readDoctorReport(report)[1];
}
function buildReport(parts: {
	run: RunContext;
	findings: DoctorFinding[];
	actions: DoctorAction[];
	failure: string | undefined;
	repoRoot: string | null;
}): DoctorReport {
	const { run, findings, actions, failure, repoRoot } = parts;
	const summary = summarize(findings, actions);
	return {
		schema_version: DOCTOR_CONTRACT_VERSION,
		tool: "rule-validator",
		tool_version: packageJson.version,
		doctor_version: DOCTOR_VERSION,
		contract_version: DOCTOR_CONTRACT_VERSION,
		run_id: readRunContext(run)[0],
		started_at: readRunContext(run)[1],
		exit_code: 0,
		artifact_persistence: readRunContext(run)[4],
		repo_root: repoRoot,
		findings,
		actions,
		summary: { ...summary, ...(failure ? { fix_failure: failure } : {}) },
	};
}
function summarize(findings: DoctorFinding[], actions: DoctorAction[]) {
	const count = (sev: string) => findings.filter((f) => readDoctorFinding(f)[1] === sev).length;
	return {
		errors: count("error"),
		warnings: count("warning"),
		infos: count("info"),
		actions_taken: actions.length,
	};
}
async function maybeApplyFixes(parts: {
	run: RunContext;
	ctx: DetectorContext;
	options: DoctorOptions;
	findings: DoctorFinding[];
}): Promise<FixOutcome> {
	const { run, ctx, options, findings } = parts;
	const fixable = findings.filter((f) => readDoctorFindingRemediation(readDoctorFinding(f)[4])[0]);
	const outcome: FixOutcome = {
		actions: [],
		actionsPlanned: fixable.map((f) => readDoctorFinding(f)[0]),
		redetect: false,
	};
	if (!readDoctorOptions(options)[2] || fixable.length === 0) return outcome;
	if (!readRunContext(run)[4]) {
		writeFixFailure(
			outcome,
			"refusing to fix: .doctor/ artifacts cannot be persisted (no backup record possible)",
		);
		return outcome;
	}
	if (readDoctorOptions(options)[3]) {
		writeFixDryRunNotice(outcome, true);
		return outcome;
	}
	return applyFixes({ run, ctx, fixable, outcome });
}
async function applyFixes(parts: {
	run: RunContext;
	ctx: DetectorContext;
	fixable: DoctorFinding[];
	outcome: FixOutcome;
}): Promise<FixOutcome> {
	const { run, ctx, fixable, outcome } = parts;
	const repoRoot = readDetectorContext(ctx)[1];
	if (!repoRoot) {
		writeFixFailure(outcome, "refusing to fix: cwd is not inside a git repository");
		return outcome;
	}
	const lock = await acquireLock(readRunContext(run)[2]);
	if (!readLockResult(lock)[0]) {
		writeFixFailure(
			outcome,
			readLockResult(lock)[1]?.startsWith("lock-error")
				? `cannot lock .doctor/: ${readLockResult(lock)[1]}`
				: `another doctor holds .doctor/lock (${readLockResult(lock)[1]})`,
		);
		writeFixLockLost(outcome, !readLockResult(lock)[1]?.startsWith("lock-error"));
		return outcome;
	}
	try {
		for (const finding of fixable) {
			if (readDoctorFinding(finding)[0] === "fm-io-gitignore-missing-doctor-dir")
				await applyGitignoreFix(run, repoRoot, outcome);
		}
		writeFixRedetect(outcome, readFixOutcomeState(outcome)[0].length > 0);
		return outcome;
	} finally {
		await releaseLock(readRunContext(run)[2]);
	}
}
async function runDetectors(
	ctx: DetectorContext,
	options: DoctorOptions,
): Promise<DoctorFinding[]> {
	const only = parseOnly(readDoctorOptions(options)[9]);
	const selected = DETECTORS.filter((d) => detectorApplies(d, options, only));
	const nested = await Promise.all(
		selected.map((d) =>
			readDetectorDescriptor(d)[2](ctx).catch((error) => detectorCrash(d, error)),
		),
	);
	return nested.flat();
}
async function loadConfigState(cwd: string): Promise<ConfigState> {
	const configPath = await findProjectConfigPath(cwd);
	if (!configPath) return { kind: "absent" };
	return readAndValidateConfig(configPath);
}
async function readAndValidateConfig(configPath: string): Promise<ConfigState> {
	const raw = await Bun.file(configPath)
		.text()
		.catch(() => null);
	if (raw === null) return { kind: "malformed", configPath, error: "file unreadable" };
	const parsed = parseJsonSafe(raw);
	if (!parsed.ok) return { kind: "malformed", configPath, error: parsed.error };
	const result = validateProjectConfig(parsed.value);
	if (!readProjectConfigValidationU0(result)[0])
		return { kind: "invalid", configPath, summary: readProjectConfigValidationU1(result)[0] };
	return { kind: "ok", config: readProjectConfigValidationU0(result)[1], configPath };
}
function buildContext(parts: ContextParts): DetectorContext {
	return {
		cwd: readContextParts(parts)[0],
		repoRoot: readContextParts(parts)[1],
		artifactPersistence: readRunContext(readContextParts(parts)[3])[4],
		configState: readContextParts(parts)[2],
	};
}
function parseJsonSafe(raw: string):
	| {
			ok: true;
			value: unknown;
	  }
	| {
			ok: false;
			error: string;
	  } {
	try {
		return { ok: true, value: JSON.parse(raw) };
	} catch (error) {
		return { ok: false, error: error instanceof Error ? error.message : String(error) };
	}
}
function detectorApplies(
	d: DetectorDescriptor,
	options: DoctorOptions,
	only: Set<string> | null,
): boolean {
	if (only && !only.has(readDetectorDescriptor(d)[0])) return false;
	if (readDoctorOptions(options)[10] && !readDetectorDescriptor(d)[1]) return false;
	return true;
}
function parseOnly(only: string | undefined): Set<string> | null {
	if (!only) return null;
	const ids = only
		.split(",")
		.map((s) => s.trim())
		.filter(Boolean);
	return ids.length > 0 ? new Set(ids) : null;
}
function detectorCrash(d: DetectorDescriptor, error: unknown): DoctorFinding[] {
	return [
		{
			id: readDetectorDescriptor(d)[0],
			severity: "error",
			title: `Detector ${readDetectorDescriptor(d)[0]} crashed — treated as a finding, not a silent pass`,
			evidence: { error: error instanceof Error ? error.message : String(error) },
			remediation: { autoFixable: false, hint: "Report this with the detector id above." },
		},
	];
}
async function applyGitignoreFix(
	run: RunContext,
	repoRoot: string,
	outcome: FixOutcome,
): Promise<void> {
	try {
		const fix = await fixGitignoreDoctorDir(run, repoRoot);
		readFixOutcomeState(outcome)[0].push(...readFixOutcome(fix)[0]);
	} catch (error) {
		writeFixFailure(
			outcome,
			error instanceof MutateError
				? `refused: ${error.message}`
				: `fix failed: ${error instanceof Error ? error.message : String(error)}`,
		);
	}
}
