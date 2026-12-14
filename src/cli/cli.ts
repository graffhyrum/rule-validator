#!/usr/bin/env bun
import { type Command } from "commander";
import { runPerFileScan, readPerFileScan } from "../file-contract/pick/analyze.ts";
import {
	assertBaselinePresent,
	applyRenamesInMemory,
	DEFAULT_BASELINE_PATH,
	readBaselineFile,
	writeBaselineIfChanged,
} from "../file-contract/record/baseline.ts";
import { assertBaselineAbsent } from "../file-contract/record/baseline-seed.ts";
import { evaluateAgainstBaseline, readEvaluateResult } from "../file-contract/record/evaluate.ts";
import { normalizeBaselineKey } from "../file-contract/record/path-key.ts";
import { printQualityReport } from "../file-contract/record/quality-report.ts";
import { readPathLines, readRenamePairs } from "../file-contract/pick/read-inputs.ts";
import { buildFileSelection, type TargetingInputs } from "../file-contract/pick/selection.ts";
import { loadProjectConfig } from "../support/config/config.ts";
import { runDoctorCli } from "../doctor/run/cli.ts";
import { exitWithResult, type ScanResult } from "../scan/text/index.ts";
import { printRunFooter } from "../scan/ast/run-frame.ts";
import {
	combineRegexAndAstScanResults,
	type CombinedScanResult,
	readCombinedScanResult,
} from "../scan/text/scan-dedup.ts";
import { failUsage, handleFatal } from "./cli-fail.ts";
import {
	argvUsesContractFlags,
	buildProgram,
	evaluationInput,
	isJsonViolationList,
	printDedupedDisplay,
	printScanResult,
} from "./cli-scan.ts";
// Read main off a binding. A direct `import.meta.main` is rewritten by Bun.build
// into `require.main === module`, which is true when the bundle is imported.
const cliMeta = import.meta;
if (cliMeta.main) {
	try {
		await main();
	} catch (e) {
		console.error(e instanceof Error ? e.message : e);
		process.exit(1);
	}
}
export type CliOptions = {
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
	const violations = readCombinedScanResult(combined)[3];
	if (shouldPrint && !isJsonViolationList(violations) && violations.length > 0) {
		printDedupedDisplay(violations);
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
export type ScanRequest = {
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
	const seedDoc = readEvaluateResult(
		await evaluateAgainstBaseline(
			evaluationInput(request, perFile, { baseline: null, seed: true }),
		),
	)[2];
	if (seedDoc) await writeBaselineIfChanged(request.baselinePath, seedDoc);
	if (!request.reportJson) {
		exitWithResult(
			0,
			readCombinedScanResult(readPerFileScan(perFile)[2])[1],
			readCombinedScanResult(readPerFileScan(perFile)[2])[2],
		);
	}
	const seeded = await evaluateAgainstBaseline(
		evaluationInput(request, perFile, { baseline: seedDoc ?? null, seed: false }),
	);
	printQualityReport({ ...readEvaluateResult(seeded)[1], exitCode: 0, ok: true });
	process.exit(0);
}
