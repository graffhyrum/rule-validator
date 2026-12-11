import pc from "picocolors";
import type { DoctorOptions, FixOutcome } from "./doctor.ts";
import { DoctorExit } from "./exit.ts";
import type { DoctorFinding, DoctorReport } from "./types.ts";
import {
	readDoctorFinding,
	readDoctorFindingRemediation,
	readDoctorReport,
	readDoctorReportSummary,
} from "./types-view.ts";

export const doctorIo = {
	readContextParts<T>(value: T) {
		return readContextParts(value);
	},
	readDoctorOptions<T>(value: T) {
		return readDoctorOptions(value);
	},
	readFixOutcomeState<T>(value: T) {
		return readFixOutcomeState(value);
	},
	writeFixDryRunNotice<T>(value: T, next: T extends { dryRunNotice?: infer V } ? V : never) {
		writeFixDryRunNotice(value, next);
	},
	writeFixFailure<T>(value: T, next: T extends { failure?: infer V } ? V : never) {
		writeFixFailure(value, next);
	},
	writeFixLockLost<T>(value: T, next: T extends { lockLost?: infer V } ? V : never) {
		writeFixLockLost(value, next);
	},
	writeFixRedetect<T>(value: T, next: T extends { redetect?: infer V } ? V : never) {
		writeFixRedetect(value, next);
	},
};

export function printExplanation(
	findings: DoctorFinding[],
	id: string,
	options: DoctorOptions,
): number {
	const match = findings.find((f) => readDoctorFinding(f)[0] === id);
	if (!match) {
		console.error(`no finding with id "${id}" in this run (${findings.length} finding(s) total)`);
		return DoctorExit.noInput;
	}
	const opts = readDoctorOptions(options);
	if (opts[0] || opts[1]) console.log(JSON.stringify(match, null, 2));
	else printFinding(match);
	return DoctorExit.healthy;
}
export function computeExitCode(
	report: DoctorReport,
	options: DoctorOptions,
	fixOutcome: FixOutcome,
): number {
	const opts = readDoctorOptions(options);
	const fix = readFixOutcomeState(fixOutcome);
	const findings = readDoctorReport(report)[2];
	if (opts[2] && opts[3]) return findingsExitCode(findings);
	if (opts[2] && fix[4]) return DoctorExit.concurrencyLost;
	if (opts[2] && fix[2]) return fix[0].length > 0 ? DoctorExit.partial : DoctorExit.refused;
	return findingsExitCode(findings);
}
export function reportAndExit(
	report: DoctorReport,
	options: DoctorOptions,
	fixOutcome: FixOutcome,
): void {
	const opts = readDoctorOptions(options);
	if (opts[4]) return;
	if (opts[5]) printTriage(report, fixOutcome);
	else if (opts[0] || opts[1]) console.log(JSON.stringify(report));
	else printHuman(report, options, fixOutcome);
}
function printHuman(report: DoctorReport, options: DoctorOptions, fixOutcome: FixOutcome): void {
	console.log(pc.dim("── rule-validator doctor ───────────────────────"));
	if (readDoctorReport(report)[2].length === 0) console.log(pc.green("✔ healthy — no findings"));
	for (const f of readDoctorReport(report)[2]) printFinding(f);
	const opts = readDoctorOptions(options);
	const fix = readFixOutcomeState(fixOutcome);
	const summary = readDoctorReportSummary(readDoctorReport(report)[3]);
	if (opts[3] && fix[1].length > 0)
		console.log(pc.cyan(`dry run — would fix: ${fix[1].join(", ")}`));
	if (fix[2]) console.log(pc.red(`fix: ${fix[2]}`));
	if (summary[2] > 0) {
		const runId = readDoctorReport(report)[0];
		console.log(pc.green(`applied ${summary[2]} action(s) — artifacts at .doctor/runs/${runId}/`));
	}
}
function printFinding(f: DoctorFinding): void {
	const found = readDoctorFinding(f);
	const hint = readDoctorFindingRemediation(found[4]);
	const color = severityColor(found[1]);
	console.log(`${color(`[${found[1]}]`)} ${found[0]} — ${found[2]}`);
	for (const [key, value] of Object.entries(found[3]))
		console.log(`    ${pc.dim(`${key}:`)} ${value}`);
	console.log(pc.dim(`    → ${hint[2] ?? hint[1] ?? "run --explain"}`));
}
function printTriage(report: DoctorReport, fixOutcome: FixOutcome): void {
	console.log(
		JSON.stringify({
			summary: readDoctorReport(report)[3],
			exit_code: readDoctorReport(report)[1],
			findings: readDoctorReport(report)[2],
			actions_planned: readFixOutcomeState(fixOutcome)[1],
			recommended_command: recommendedCommand(report),
			capabilities_url: "rule-validator doctor capabilities --json",
		}),
	);
}
function findingsExitCode(findings: DoctorFinding[]): number {
	return findings.length === 0 ? DoctorExit.healthy : DoctorExit.findings;
}
function recommendedCommand(report: DoctorReport): string {
	if (readDoctorReportSummary(readDoctorReport(report)[3])[2] > 0)
		return "rule-validator doctor undo latest   # restore if the change is unwanted";
	if (
		readDoctorReport(report)[2].some(
			(f) => readDoctorFindingRemediation(readDoctorFinding(f)[4])[0],
		)
	)
		return "rule-validator doctor --fix";
	return "rule-validator doctor --explain <finding-id>";
}
function severityColor(severity: DoctorFinding["severity"]): (text: string) => string {
	if (severity === "error") return pc.red;
	return severity === "warning" ? pc.yellow : pc.dim;
}

function readDoctorOptions<T>(value: T) {
	const view = value as {
		readonly json: T extends { json?: infer V } ? V : never;
		readonly robot: T extends { robot?: infer V } ? V : never;
		readonly fix: T extends { fix?: infer V } ? V : never;
		readonly dryRun: T extends { dryRun?: infer V } ? V : never;
		readonly silent: T extends { silent?: infer V } ? V : never;
		readonly robotTriage: T extends { robotTriage?: infer V } ? V : never;
		readonly explain: T extends { explain?: infer V } ? V : never;
		readonly skipArtifactWrites: T extends { skipArtifactWrites?: infer V } ? V : never;
		readonly cwd: T extends { cwd?: infer V } ? V : never;
		readonly only: T extends { only?: infer V } ? V : never;
		readonly quick: T extends { quick?: infer V } ? V : never;
	};
	return [
		view.json,
		view.robot,
		view.fix,
		view.dryRun,
		view.silent,
		view.robotTriage,
		view.explain,
		view.skipArtifactWrites,
		view.cwd,
		view.only,
		view.quick,
	] as [
		typeof view.json,
		typeof view.robot,
		typeof view.fix,
		typeof view.dryRun,
		typeof view.silent,
		typeof view.robotTriage,
		typeof view.explain,
		typeof view.skipArtifactWrites,
		typeof view.cwd,
		typeof view.only,
		typeof view.quick,
	];
}
function readFixOutcomeState<T>(value: T) {
	const view = value as {
		readonly actions: T extends { actions?: infer V } ? V : never;
		readonly actionsPlanned: T extends { actionsPlanned?: infer V } ? V : never;
		readonly failure: T extends { failure?: infer V } ? V : never;
		readonly dryRunNotice: T extends { dryRunNotice?: infer V } ? V : never;
		readonly lockLost: T extends { lockLost?: infer V } ? V : never;
		readonly redetect: T extends { redetect?: infer V } ? V : never;
	};
	return [
		view.actions,
		view.actionsPlanned,
		view.failure,
		view.dryRunNotice,
		view.lockLost,
		view.redetect,
	] as [
		typeof view.actions,
		typeof view.actionsPlanned,
		typeof view.failure,
		typeof view.dryRunNotice,
		typeof view.lockLost,
		typeof view.redetect,
	];
}
function readContextParts<T>(value: T) {
	const view = value as {
		readonly cwd: T extends { cwd?: infer V } ? V : never;
		readonly repoRoot: T extends { repoRoot?: infer V } ? V : never;
		readonly configState: T extends { configState?: infer V } ? V : never;
		readonly run: T extends { run?: infer V } ? V : never;
	};
	return [view.cwd, view.repoRoot, view.configState, view.run] as [
		typeof view.cwd,
		typeof view.repoRoot,
		typeof view.configState,
		typeof view.run,
	];
}
function writeFixFailure<T>(value: T, next: T extends { failure?: infer V } ? V : never): void {
	(value as { failure: T extends { failure?: infer V } ? V : never }).failure = next;
}
function writeFixDryRunNotice<T>(
	value: T,
	next: T extends { dryRunNotice?: infer V } ? V : never,
): void {
	(value as { dryRunNotice: T extends { dryRunNotice?: infer V } ? V : never }).dryRunNotice = next;
}
function writeFixLockLost<T>(value: T, next: T extends { lockLost?: infer V } ? V : never): void {
	(value as { lockLost: T extends { lockLost?: infer V } ? V : never }).lockLost = next;
}
function writeFixRedetect<T>(value: T, next: T extends { redetect?: infer V } ? V : never): void {
	(value as { redetect: T extends { redetect?: infer V } ? V : never }).redetect = next;
}
