import { createCommand, type Command } from "commander";
import packageJson from "../../package.json";
import { runPerFileScan, readPerFileScan } from "../file-contract/pick/analyze.ts";
import { readBaselineFile } from "../file-contract/record/baseline.ts";
import {
	evaluateAgainstBaseline,
	exitCodeWithoutBaseline,
	readEvaluateResult,
} from "../file-contract/record/evaluate.ts";
import { printQualityReport } from "../file-contract/record/quality-report.ts";
import { DEFAULT_SCAN_PATTERN, readFileSelection } from "../file-contract/pick/selection.ts";
import {
	exitWithResult,
	printViolations,
	type DisplayViolation,
	type JsonViolation,
} from "../scan/text/index.ts";
import { printRunHeader } from "../scan/ast/run-frame.ts";
import { type CombinedScanResult, readCombinedScanResult } from "../scan/text/scan-dedup.ts";
import {
	readDisplayViolation,
	readJsonViolation,
	readPrintableViolation,
} from "../scan/text/violation-view.ts";
import type { ScanRequest } from "./cli.ts";

const CONTRACT_FLAG_PREFIXES = [
	"--files",
	"--files-from",
	"--renames-from",
	"--report",
	"--baseline",
	"--update-baseline",
	"--seed",
] as const;

export async function printScanResult(
	request: ScanRequest,
	loaded: {
		baselineOnDisk: Awaited<ReturnType<typeof readBaselineFile>>;
		effectiveBaseline: Awaited<ReturnType<typeof readBaselineFile>>;
	},
	perFile: Awaited<ReturnType<typeof runPerFileScan>>,
): Promise<void> {
	const evaluated = await evaluateAgainstBaseline({
		...evaluationInput(request, perFile, {
			baseline: loaded.effectiveBaseline,
			seed: false,
		}),
		baselineOnDisk: loaded.baselineOnDisk,
		updateBaseline: Boolean(readOpts(readScanRequest(request)[0])[0]),
	});
	const exitCode = resolveExitCode({
		baselineOnDisk: loaded.baselineOnDisk,
		perFile,
		evaluatedExit: readEvaluateResult(evaluated)[0],
	});
	if (readScanRequest(request)[1]) {
		printQualityReport({ ...readEvaluateResult(evaluated)[1], exitCode, ok: exitCode === 0 });
		process.exit(exitCode);
	}
	if (!readOpts(readScanRequest(request)[0])[1]) printRunHeader();
	printLegacyViolations(readPerFileScan(perFile)[2]);
	if (readOpts(readScanRequest(request)[0])[1]) outputJsonAndExit(readPerFileScan(perFile)[2]);
	const reportedErrors = reportedErrorCount(
		loaded.baselineOnDisk,
		exitCode,
		readCombinedScanResult(readPerFileScan(perFile)[2])[0],
	);
	exitWithResult(
		reportedErrors,
		readCombinedScanResult(readPerFileScan(perFile)[2])[1],
		readCombinedScanResult(readPerFileScan(perFile)[2])[2],
	);
}
export function reportedErrorCount(
	baselineOnDisk: Awaited<ReturnType<typeof readBaselineFile>>,
	exitCode: number,
	errorCount: number,
): number {
	if (!baselineOnDisk) return errorCount;
	if (exitCode === 1) return 1;
	return 0;
}
export function evaluationInput(
	request: ScanRequest,
	perFile: Awaited<ReturnType<typeof runPerFileScan>>,
	mode: {
		readonly baseline: Awaited<ReturnType<typeof readBaselineFile>>;
		readonly seed: boolean;
	},
) {
	return {
		baselineOnDisk: mode.baseline,
		effectiveBaseline: mode.baseline,
		reportKeys: readPerFileScan(perFile)[0],
		errorCountByFile: readPerFileScan(perFile)[1],
		updateBaseline: false,
		seed: mode.seed,
		fullScan: mode.seed || readFileSelection(readScanRequest(request)[3])[0] === "full",
		baselinePath: readScanRequest(request)[2],
	};
}
export function printLegacyViolations(result: CombinedScanResult): void {
	const violations = readCombinedScanResult(result)[3];
	if (!Array.isArray(violations) || violations.length === 0) return;
	if (isJsonViolationList(violations)) return;
	printDedupedDisplay(violations);
}
export function buildProgram(): Command {
	const program = createCommand("rule-validator");
	program.description("Validate TypeScript/JavaScript files against lint rules");
	program.version(packageJson.version, "-V, --version");
	program.argument("[pattern]", "glob pattern for files to scan");
	program
		.option("--files <path>", "file to include in a scoped run", collectPaths, [])
		.option("--files-from <path>", "newline-separated paths, or - for stdin")
		.option("--renames-from <path>", "from<TAB>to rename map for baseline carry")
		.option("--report <format>", "structured report format (choices: json)")
		.option("--baseline <path>", "path to the violation baseline file")
		.option("--update-baseline", "shrink stored baseline counts after a clean run")
		.option("--seed", "create a baseline from the current violation counts (full scan)")
		.option("--json", "output results as JSON (legacy scan format)");
	return program;
}
export function collectPaths(value: string, previous: string[]): string[] {
	return previous.concat([value]);
}
export function argvUsesContractFlags(argv: string[]): boolean {
	return argv.some((arg) =>
		CONTRACT_FLAG_PREFIXES.some((prefix) => arg === prefix || arg.startsWith(`${prefix}=`)),
	);
}
export function resolveExitCode(context: {
	baselineOnDisk: Awaited<ReturnType<typeof readBaselineFile>>;
	perFile: Awaited<ReturnType<typeof runPerFileScan>>;
	evaluatedExit: number;
}): number {
	if (context.baselineOnDisk) return context.evaluatedExit;
	return exitCodeWithoutBaseline(
		readPerFileScan(context.perFile)[1],
		readPerFileScan(context.perFile)[0],
	);
}
export function isJsonViolationList(
	violations: JsonViolation[] | DisplayViolation[],
): violations is JsonViolation[] {
	const first = violations[0];
	return (
		violations.length > 0 &&
		first !== undefined &&
		"rule" in first &&
		typeof readJsonViolation(first)[3] === "string"
	);
}
export function printDedupedDisplay(violations: DisplayViolation[]): void {
	const sorted = [...violations].sort((a, b) => {
		if (readDisplayViolation(a)[0] !== readDisplayViolation(b)[0])
			return readDisplayViolation(a)[0].localeCompare(readDisplayViolation(b)[0]);
		if (readPrintableViolation(a)[0] !== readPrintableViolation(b)[0])
			return readPrintableViolation(a)[0] - readPrintableViolation(b)[0];
		return readPrintableViolation(a)[1] - readPrintableViolation(b)[1];
	});
	const byFile = new Map<string, DisplayViolation[]>();
	for (const v of sorted) {
		const group = byFile.get(readDisplayViolation(v)[0]) ?? [];
		if (!byFile.has(readDisplayViolation(v)[0])) byFile.set(readDisplayViolation(v)[0], group);
		group.push(v);
	}
	for (const [file, viols] of byFile) {
		const printable = viols.map((v) => ({
			line: readPrintableViolation(v)[0],
			column: readPrintableViolation(v)[1],
			rule: readPrintableViolation(v)[2],
			match: readPrintableViolation(v)[3],
			sourceLine: readPrintableViolation(v)[4],
		}));
		printViolations(file, printable);
	}
}
function readScanRequest<T>(value: T) {
	const view = value as {
		readonly opts: T extends { opts?: infer V } ? V : never;
		readonly reportJson: T extends { reportJson?: infer V } ? V : never;
		readonly baselinePath: T extends { baselinePath?: infer V } ? V : never;
		readonly selection: T extends { selection?: infer V } ? V : never;
	};
	return [view.opts, view.reportJson, view.baselinePath, view.selection] as [
		typeof view.opts,
		typeof view.reportJson,
		typeof view.baselinePath,
		typeof view.selection,
	];
}
function readOpts<T>(value: T) {
	const view = value as {
		readonly updateBaseline: T extends { updateBaseline?: infer V } ? V : never;
		readonly json: T extends { json?: infer V } ? V : never;
	};
	return [view.updateBaseline, view.json] as [typeof view.updateBaseline, typeof view.json];
}
export function outputJsonAndExit(result: CombinedScanResult): never {
	console.log(JSON.stringify(result));
	process.exit(readCombinedScanResult(result)[0] > 0 ? 1 : 0);
}
export type { CombinedScanResult };
export { DEFAULT_SCAN_PATTERN as DEFAULT_PATTERN };
