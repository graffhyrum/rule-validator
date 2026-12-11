import { type BaselineDocument, writeBaselineIfChanged } from "./baseline.ts";
import { allowedCount, buildSeedBaseline, pruneMissingKeys } from "./baseline-seed.ts";
import { buildQualityReport } from "./quality-report.ts";
import type { QualityReport, QualityReportFile } from "./types.ts";
import { readBaselineDocument, readQualityReportFile } from "./types.ts";

export type EvaluateOptions = {
	baselineOnDisk: BaselineDocument | null;
	effectiveBaseline: BaselineDocument | null;
	reportKeys: string[];
	errorCountByFile: Map<string, number>;
	updateBaseline: boolean;
	seed: boolean;
	fullScan: boolean;
	baselinePath: string;
};

export type EvaluateResult = {
	exitCode: number;
	report: QualityReport;
	seedBaseline?: BaselineDocument;
};

export async function evaluateAgainstBaseline(opts: EvaluateOptions): Promise<EvaluateResult> {
	const rows = buildReportRows(opts.reportKeys, opts.errorCountByFile, opts.effectiveBaseline);
	const failed = rows.some((row) => readQualityReportFile(row)[2] === "fail");
	const report = buildQualityReport(rows, failed ? 1 : 0);
	if (opts.seed) return seedResult(opts, report);
	if (opts.updateBaseline && opts.effectiveBaseline) {
		return writeShrunkBaseline(opts, rows, { report, failed });
	}
	return { exitCode: failed ? 1 : 0, report };
}
function seedResult(opts: EvaluateOptions, report: QualityReport): EvaluateResult {
	return { exitCode: 0, report, seedBaseline: buildSeedBaseline(opts.errorCountByFile) };
}
async function writeShrunkBaseline(
	opts: EvaluateOptions,
	rows: readonly QualityReportFile[],
	outcome: { readonly report: QualityReport; readonly failed: boolean },
): Promise<EvaluateResult> {
	if (outcome.failed || !opts.effectiveBaseline) return { exitCode: 1, report: outcome.report };
	const next = shrinkCounts(opts.effectiveBaseline, opts, rows);
	await writeBaselineIfChanged(opts.baselinePath, next);
	return { exitCode: 0, report: outcome.report };
}
function shrinkCounts(
	baseline: BaselineDocument,
	opts: EvaluateOptions,
	rows: readonly QualityReportFile[],
): BaselineDocument {
	const files = { ...readBaselineDocument(baseline)[0] };
	for (const row of rows) rememberCount(files, row);
	const next = { ...baseline, files };
	if (!opts.fullScan) return next;
	return pruneMissingKeys(next, new Set(opts.reportKeys));
}
function rememberCount(files: Record<string, number>, row: QualityReportFile): void {
	if (readQualityReportFile(row)[1] > 0) {
		storePositiveCount(files, row);
		return;
	}
	clearZeroCount(files, readQualityReportFile(row)[0]);
}
function storePositiveCount(files: Record<string, number>, row: QualityReportFile): void {
	const previous = files[readQualityReportFile(row)[0]];
	if (previous === undefined || readQualityReportFile(row)[1] < previous)
		files[readQualityReportFile(row)[0]] = readQualityReportFile(row)[1];
}
function clearZeroCount(files: Record<string, number>, path: string): void {
	if (files[path] !== undefined) delete files[path];
}

function buildReportRows(
	reportKeys: string[],
	errorCountByFile: Map<string, number>,
	baseline: BaselineDocument | null,
): QualityReportFile[] {
	return reportKeys.map((path) => {
		const violations = errorCountByFile.get(path) ?? 0;
		const baselineCount = allowedCount(baseline, path);
		const status = violations <= baselineCount ? "ok" : "fail";
		return { path, violations, baseline: baselineCount, status };
	});
}

export function exitCodeWithoutBaseline(
	errorCountByFile: Map<string, number>,
	reportKeys: string[],
): number {
	for (const key of reportKeys) {
		if ((errorCountByFile.get(key) ?? 0) > 0) return 1;
	}
	return 0;
}

export function readEvaluateResult<T>(value: T) {
	const view = value as {
		readonly exitCode: T extends { exitCode?: infer V } ? V : never;
		readonly report: T extends { report?: infer V } ? V : never;
		readonly seedBaseline: T extends { seedBaseline?: infer V } ? V : never;
	};
	return [view.exitCode, view.report, view.seedBaseline] as [
		typeof view.exitCode,
		typeof view.report,
		typeof view.seedBaseline,
	];
}
