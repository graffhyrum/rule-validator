export const QUALITY_REPORT_SCHEMA = "ts-quality/quality-report/v1" as const;
export const BASELINE_VERSION = 1 as const;

export type QualityReportFile = {
	path: string;
	violations: number;
	baseline: number;
	status: "ok" | "fail";
};

export type QualityReport = {
	schema: typeof QUALITY_REPORT_SCHEMA;
	tool: "rule-validator";
	exitCode: number;
	ok: boolean;
	files: QualityReportFile[];
	totals: { files: number; violations: number; failed: number };
};

export type BaselineDocument = {
	version: typeof BASELINE_VERSION;
	files: Record<string, number>;
};

export type RenamePair = { from: string; to: string };

export function readRenamePair<T>(value: T) {
	const view = value as {
		readonly from: T extends { from?: infer V } ? V : never;
		readonly to: T extends { to?: infer V } ? V : never;
	};
	return [view.from, view.to] as [typeof view.from, typeof view.to];
}
export function readBaselineDocument<T>(value: T) {
	const view = value as {
		readonly files: T extends { files?: infer V } ? V : never;
	};
	return [view.files] as [typeof view.files];
}
export function readQualityReportFile<T>(value: T) {
	const view = value as {
		readonly path: T extends { path?: infer V } ? V : never;
		readonly violations: T extends { violations?: infer V } ? V : never;
		readonly status: T extends { status?: infer V } ? V : never;
	};
	return [view.path, view.violations, view.status] as [
		typeof view.path,
		typeof view.violations,
		typeof view.status,
	];
}
export function readQualityReport<T>(value: T) {
	const view = value as {
		readonly schema: T extends { schema?: infer V } ? V : never;
	};
	return [view.schema] as [typeof view.schema];
}
