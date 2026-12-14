import { comparePath } from "./path-key.ts";
import {
	QUALITY_REPORT_SCHEMA,
	type QualityReport,
	type QualityReportFile,
	readQualityReportFile,
} from "./types.ts";

export function buildQualityReport(rows: QualityReportFile[], exitCode: number): QualityReport {
	const failed = rows.filter((r) => readQualityReportFile(r)[2] === "fail").length;
	const violations = rows.reduce((sum, r) => sum + readQualityReportFile(r)[1], 0);
	return {
		schema: QUALITY_REPORT_SCHEMA,
		tool: "rule-validator",
		exitCode,
		ok: exitCode === 0,
		files: [...rows].sort((a, b) =>
			comparePath(readQualityReportFile(a)[0], readQualityReportFile(b)[0]),
		),
		totals: { files: rows.length, violations, failed },
	};
}

export function printQualityReport(report: QualityReport): void {
	console.log(JSON.stringify(report));
}
