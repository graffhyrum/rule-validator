#!/usr/bin/env bun
import { createCommand, type Command } from "commander";
import packageJson from "../package.json";
import { runPerFileScan } from "./file-contract/analyze.ts";
import {
	assertBaselineAbsent,
	assertBaselinePresent,
	applyRenamesInMemory,
	DEFAULT_BASELINE_PATH,
	readBaselineFile,
	writeBaselineIfChanged,
} from "./file-contract/baseline.ts";
import { evaluateAgainstBaseline, exitCodeWithoutBaseline } from "./file-contract/evaluate.ts";
import { normalizeBaselineKey, UsageError } from "./file-contract/path-key.ts";
import { printQualityReport } from "./file-contract/quality-report.ts";
import { readPathLines, readRenamePairs } from "./file-contract/read-inputs.ts";
import {
	buildFileSelection,
	DEFAULT_SCAN_PATTERN,
	type TargetingInputs,
} from "./file-contract/selection.ts";
import { loadProjectConfig } from "./config.ts";
import { runDoctorCli } from "./doctor/cli.ts";
import {
	exitWithResult,
	type DisplayViolation,
	type JsonViolation,
	printViolations,
	type ScanResult,
} from "./index.ts";
import { printRunFooter, printRunHeader } from "./run-frame.ts";
import { combineRegexAndAstScanResults, type CombinedScanResult } from "./scan-dedup.ts";
const CONTRACT_FLAG_PREFIXES = [
	"--files",
	"--files-from",
	"--renames-from",
	"--report",
	"--baseline",
	"--update-baseline",
	"--seed",
] as const;
if (import.meta.main) {
	try {
		await main();
	} catch (e) {
		console.error(e instanceof Error ? e.message : e);
		process.exit(1);
	}
}
type CliOptions = {
	files: string[];
	filesFrom?: string;
	renamesFrom?: string;
	report?: string;
	baseline?: string;
	updateBaseline?: boolean;
	seed?: boolean;
	json?: boolean;
};
export function deduplicateAndPrint(
	regex: ScanResult,
	ast: ScanResult,
	shouldPrint: boolean = true,
): CombinedScanResult {
	const combined = combineRegexAndAstScanResults(regex, ast);
	if (shouldPrint && !isJsonViolationList(combined.violations) && combined.violations.length > 0) {
		printDedupedDisplay(combined.violations);
	}
	return combined;
}
export async function main(argv?: string[]): Promise<void> {
	const effectiveArgv = argv ?? process.argv;
	if (await runDoctorCommand(effectiveArgv)) return;
	const program = buildProgram();
	program.parse(effectiveArgv);
	const opts = program.opts<CliOptions>();
	const reportJson = resolveReportMode(opts);
	const paths = await collectScanPaths(opts, program, reportJson);
	const renamePairs = await readRenameInputs(opts, reportJson);
	const config = await loadProjectConfig();
	const selection = await selectFiles(paths.targeting, paths.literalPaths, reportJson);
	try {
		await runScan({
			opts,
			reportJson,
			baselinePath: opts.baseline ?? DEFAULT_BASELINE_PATH,
			renamePairs,
			selection,
			config,
		});
	} catch (error) {
		if (!opts.json && !reportJson) printRunFooter({ kind: "crashed" });
		handleFatal(error, reportJson);
	}
}
async function runDoctorCommand(argv: string[]): Promise<boolean> {
	if (argv[2] !== "doctor") return false;
	if (argvUsesContractFlags(argv)) {
		console.error("rule-validator: file-scoped flags are not supported with doctor");
		process.exit(2);
	}
	await runDoctorCli(argv.slice(3));
	return true;
}
function resolveReportMode(opts: CliOptions): boolean {
	if (opts.report !== undefined && opts.report !== "json") {
		failUsage("unsupported --report format (choices: json)");
	}
	const reportJson = opts.report === "json";
	if (reportJson && opts.json) failUsage("cannot combine --report json with --json");
	return reportJson;
}
async function collectScanPaths(
	opts: CliOptions,
	program: Command,
	reportJson: boolean,
): Promise<{ literalPaths: string[]; targeting: TargetingInputs }> {
	rejectIncompatibleSelection(opts, program);
	const literalPaths = normalizedFileFlags(opts, reportJson);
	const fromFile = await readFilesFrom(opts, reportJson);
	const legacyPatternPresent = program.args.length > 0;
	return {
		literalPaths: literalPaths.concat(fromFile.paths),
		targeting: {
			filesFlags: opts.files,
			filesFromPresent: Boolean(opts.filesFrom),
			filesFromEmpty: fromFile.empty,
			legacyPatternPresent,
			legacyPattern: legacyPatternPresent ? program.args[0] : undefined,
		},
	};
}
function rejectIncompatibleSelection(opts: CliOptions, program: Command): void {
	const targeted = opts.files.length > 0 || Boolean(opts.filesFrom) || program.args.length > 0;
	if (opts.seed && targeted) failUsage("--seed requires a full scan with no file targeting");
	if (opts.updateBaseline && opts.seed) failUsage("cannot combine --seed with --update-baseline");
	const bothStdin = opts.filesFrom === "-" && opts.renamesFrom === "-";
	if (opts.filesFrom && opts.renamesFrom && bothStdin) {
		failUsage("cannot read --files-from and --renames-from from stdin at the same time");
	}
}
function normalizedFileFlags(opts: CliOptions, reportJson: boolean): string[] {
	const literalPaths: string[] = [];
	for (const file of opts.files) {
		try {
			literalPaths.push(normalizeBaselineKey(file));
		} catch (error) {
			handleFatal(error, reportJson);
		}
	}
	return literalPaths;
}
async function readFilesFrom(
	opts: CliOptions,
	reportJson: boolean,
): Promise<{ paths: string[]; empty: boolean }> {
	if (!opts.filesFrom) return { paths: [], empty: false };
	try {
		const paths = await readPathLines(opts.filesFrom, "--files-from");
		return { paths, empty: paths.length === 0 };
	} catch (error) {
		handleFatal(error, reportJson);
	}
}
async function readRenameInputs(
	opts: CliOptions,
	reportJson: boolean,
): Promise<Awaited<ReturnType<typeof readRenamePairs>>> {
	if (!opts.renamesFrom) return [];
	try {
		return await readRenamePairs(opts.renamesFrom, "--renames-from");
	} catch (error) {
		handleFatal(error, reportJson);
	}
}
async function selectFiles(
	targeting: TargetingInputs,
	literalPaths: string[],
	reportJson: boolean,
): Promise<Awaited<ReturnType<typeof buildFileSelection>>> {
	try {
		return await buildFileSelection(targeting, literalPaths);
	} catch (error) {
		handleFatal(error, reportJson);
	}
}
type ScanRequest = {
	readonly opts: CliOptions;
	readonly reportJson: boolean;
	readonly baselinePath: string;
	readonly renamePairs: Awaited<ReturnType<typeof readRenamePairs>>;
	readonly selection: Awaited<ReturnType<typeof buildFileSelection>>;
	readonly config: Awaited<ReturnType<typeof loadProjectConfig>>;
};
async function runScan(request: ScanRequest): Promise<void> {
	const loaded = await loadBaseline(request);
	const perFile = await runPerFileScan(request.selection, request.config, {
		json: request.reportJson || Boolean(request.opts.json),
	});
	if (request.opts.seed) {
		await writeSeed(request, perFile);
		return;
	}
	await printScanResult(request, loaded, perFile);
}
async function loadBaseline(request: ScanRequest): Promise<{
	baselineOnDisk: Awaited<ReturnType<typeof readBaselineFile>>;
	effectiveBaseline: Awaited<ReturnType<typeof readBaselineFile>>;
}> {
	if (request.opts.seed) await assertBaselineAbsent(request.baselinePath);
	let baselineOnDisk: Awaited<ReturnType<typeof readBaselineFile>> = null;
	try {
		baselineOnDisk = await readBaselineFile(request.baselinePath);
	} catch (error) {
		handleFatal(error, request.reportJson);
	}
	if (request.opts.updateBaseline) {
		try {
			assertBaselinePresent(baselineOnDisk);
		} catch (error) {
			handleFatal(error, request.reportJson);
		}
	}
	return {
		baselineOnDisk,
		effectiveBaseline: await renamedBaseline(request, baselineOnDisk),
	};
}
async function renamedBaseline(
	request: ScanRequest,
	baselineOnDisk: Awaited<ReturnType<typeof readBaselineFile>>,
): Promise<Awaited<ReturnType<typeof readBaselineFile>>> {
	if (!baselineOnDisk || request.renamePairs.length === 0) return baselineOnDisk;
	try {
		return await applyRenamesInMemory(baselineOnDisk, request.renamePairs);
	} catch (error) {
		handleFatal(error, request.reportJson);
	}
}
async function writeSeed(
	request: ScanRequest,
	perFile: Awaited<ReturnType<typeof runPerFileScan>>,
): Promise<void> {
	const seedDoc = (
		await evaluateAgainstBaseline(evaluationInput(request, perFile, { baseline: null, seed: true }))
	).seedBaseline;
	if (seedDoc) await writeBaselineIfChanged(request.baselinePath, seedDoc);
	if (!request.reportJson) {
		exitWithResult(0, perFile.combined.warningCount, perFile.combined.fileCount);
	}
	const seeded = await evaluateAgainstBaseline(
		evaluationInput(request, perFile, { baseline: seedDoc ?? null, seed: false }),
	);
	printQualityReport({ ...seeded.report, exitCode: 0, ok: true });
	process.exit(0);
}
async function printScanResult(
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
		updateBaseline: Boolean(request.opts.updateBaseline),
	});
	const exitCode = resolveExitCode({
		baselineOnDisk: loaded.baselineOnDisk,
		perFile,
		evaluatedExit: evaluated.exitCode,
	});
	if (request.reportJson) {
		printQualityReport({ ...evaluated.report, exitCode, ok: exitCode === 0 });
		process.exit(exitCode);
	}
	if (!request.opts.json) printRunHeader();
	printLegacyViolations(perFile.combined);
	if (request.opts.json) outputJsonAndExit(perFile.combined);
	const reportedErrors = reportedErrorCount(
		loaded.baselineOnDisk,
		exitCode,
		perFile.combined.errorCount,
	);
	exitWithResult(reportedErrors, perFile.combined.warningCount, perFile.combined.fileCount);
}
function reportedErrorCount(
	baselineOnDisk: Awaited<ReturnType<typeof readBaselineFile>>,
	exitCode: number,
	errorCount: number,
): number {
	if (!baselineOnDisk) return errorCount;
	if (exitCode === 1) return 1;
	return 0;
}
function evaluationInput(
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
		reportKeys: perFile.reportKeys,
		errorCountByFile: perFile.errorCountByFile,
		updateBaseline: false,
		seed: mode.seed,
		fullScan: mode.seed || request.selection.mode === "full",
		baselinePath: request.baselinePath,
	};
}
function printLegacyViolations(result: CombinedScanResult): void {
	const violations = result.violations;
	if (!Array.isArray(violations) || violations.length === 0) return;
	if (isJsonViolationList(violations)) return;
	printDedupedDisplay(violations);
}
function buildProgram(): Command {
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
function collectPaths(value: string, previous: string[]): string[] {
	return previous.concat([value]);
}
function argvUsesContractFlags(argv: string[]): boolean {
	return argv.some((arg) =>
		CONTRACT_FLAG_PREFIXES.some((prefix) => arg === prefix || arg.startsWith(`${prefix}=`)),
	);
}
function failUsage(message: string): never {
	console.error(`rule-validator: ${message}`);
	process.exit(2);
}
function handleFatal(error: unknown, reportJson: boolean): never {
	const message = error instanceof Error ? error.message : String(error);
	console.error(`rule-validator: ${message}`);
	let code = 1;
	if (error instanceof UsageError) code = 2;
	else if (reportJson) code = 2;
	process.exit(code);
}
function resolveExitCode(context: {
	baselineOnDisk: Awaited<ReturnType<typeof readBaselineFile>>;
	perFile: Awaited<ReturnType<typeof runPerFileScan>>;
	evaluatedExit: number;
}): number {
	if (context.baselineOnDisk) return context.evaluatedExit;
	return exitCodeWithoutBaseline(context.perFile.errorCountByFile, context.perFile.reportKeys);
}
function isJsonViolationList(
	violations: JsonViolation[] | DisplayViolation[],
): violations is JsonViolation[] {
	const first = violations[0];
	return (
		violations.length > 0 &&
		first !== undefined &&
		"rule" in first &&
		typeof first.rule === "string"
	);
}
function printDedupedDisplay(violations: DisplayViolation[]): void {
	const sorted = [...violations].sort((a, b) => {
		if (a.file !== b.file) return a.file.localeCompare(b.file);
		if (a.line !== b.line) return a.line - b.line;
		return a.column - b.column;
	});
	const byFile = new Map<string, DisplayViolation[]>();
	for (const v of sorted) {
		const group = byFile.get(v.file) ?? [];
		if (!byFile.has(v.file)) byFile.set(v.file, group);
		group.push(v);
	}
	for (const [file, viols] of byFile) {
		const printable = viols.map((v) => ({
			line: v.line,
			column: v.column,
			rule: v.rule,
			match: v.match,
			sourceLine: v.sourceLine,
		}));
		printViolations(file, printable);
	}
}
function outputJsonAndExit(result: CombinedScanResult): never {
	console.log(JSON.stringify(result));
	process.exit(result.errorCount > 0 ? 1 : 0);
}
export type { CombinedScanResult };
export { DEFAULT_SCAN_PATTERN as DEFAULT_PATTERN };
