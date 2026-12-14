import type { DisplayViolation, JsonViolation, ScanResult } from "./index.ts";
import { toRelativePosix } from "../../support/paths/paths.ts";
import {
	readDisplayViolation,
	readJsonViolation,
	readPrintableViolation,
	readPrintableViolationRule,
	readScanResult,
} from "./violation-view.ts";

export type CombinedScanResult = {
	errorCount: number;
	warningCount: number;
	fileCount: number;
	violations: JsonViolation[] | DisplayViolation[];
};

type ScanLike = Pick<
	ScanResult,
	"errorCount" | "warningCount" | "fileCount" | "violations" | "displayViolations"
>;

export function combineRegexAndAstScanResults(regex: ScanLike, ast: ScanLike): CombinedScanResult {
	const regexDisplay = readScanResult(regex)[4] ?? [];
	const astDisplay = readScanResult(ast)[4] ?? [];
	const dedupedDisplay = deduplicateDisplayViolations(regexDisplay, astDisplay);
	const regexViolations = readScanResult(regex)[3] ?? [];
	const astViolations = readScanResult(ast)[3] ?? [];
	const dedupedJson = deduplicateJsonViolations(regexViolations, astViolations);
	const { errorCount, warningCount } = countCombinedSeverities({
		dedupedDisplay,
		dedupedJson,
		regex,
		ast,
	});
	return {
		errorCount,
		warningCount,
		fileCount: (readScanResult(regex)[2] ?? 0) + (readScanResult(ast)[2] ?? 0),
		violations: dedupedJson.length > 0 ? dedupedJson : dedupedDisplay,
	};
}

function countCombinedSeverities(context: {
	dedupedDisplay: DisplayViolation[];
	dedupedJson: JsonViolation[];
	regex: { errorCount: number; warningCount: number };
	ast: { errorCount: number; warningCount: number };
}): { errorCount: number; warningCount: number } {
	const { dedupedDisplay, dedupedJson, regex, ast } = context;
	if (dedupedDisplay.length > 0) {
		let errorCount = 0;
		let warningCount = 0;
		for (const v of dedupedDisplay) {
			if (readPrintableViolationRule(readPrintableViolation(v)[2])[1] === "error") errorCount++;
			else warningCount++;
		}
		return { errorCount, warningCount };
	}
	if (dedupedJson.length > 0) {
		let errorCount = 0;
		let warningCount = 0;
		for (const v of dedupedJson) {
			if (readJsonViolation(v)[4] === "error") errorCount++;
			else warningCount++;
		}
		return { errorCount, warningCount };
	}
	return {
		errorCount: regex.errorCount + ast.errorCount,
		warningCount: regex.warningCount + ast.warningCount,
	};
}

export function deduplicateDisplayViolations(
	regexDisplay: DisplayViolation[],
	astDisplay: DisplayViolation[],
): DisplayViolation[] {
	const deduped = new Map<string, DisplayViolation>();
	for (const v of regexDisplay) {
		const normalizedFile = toRelativePosix(readDisplayViolation(v)[0]);
		const key = `${normalizedFile}:${readPrintableViolation(v)[0]}:${readPrintableViolation(v)[1]}:${readPrintableViolationRule(readPrintableViolation(v)[2])[0]}`;
		deduped.set(key, { ...v, file: normalizedFile });
	}
	for (const v of astDisplay) {
		const normalizedFile = toRelativePosix(readDisplayViolation(v)[0]);
		const key = `${normalizedFile}:${readPrintableViolation(v)[0]}:${readPrintableViolation(v)[1]}:${readPrintableViolationRule(readPrintableViolation(v)[2])[0]}`;
		if (!deduped.has(key)) {
			deduped.set(key, { ...v, file: normalizedFile });
		}
	}
	return Array.from(deduped.values());
}

export function deduplicateJsonViolations(
	regexViolations: JsonViolation[],
	astViolations: JsonViolation[],
): JsonViolation[] {
	const deduped = new Map<string, JsonViolation>();
	for (const v of regexViolations) {
		const file = toRelativePosix(readJsonViolation(v)[0]);
		const key = `${file}:${readJsonViolation(v)[1]}:${readJsonViolation(v)[2]}:${readJsonViolation(v)[3]}`;
		deduped.set(key, { ...v, file });
	}
	for (const v of astViolations) {
		const file = toRelativePosix(readJsonViolation(v)[0]);
		const key = `${file}:${readJsonViolation(v)[1]}:${readJsonViolation(v)[2]}:${readJsonViolation(v)[3]}`;
		if (!deduped.has(key)) {
			deduped.set(key, { ...v, file });
		}
	}
	return Array.from(deduped.values());
}

export function readCombinedScanResult<T>(value: T) {
	const view = value as {
		readonly errorCount: T extends { errorCount?: infer V } ? V : never;
		readonly warningCount: T extends { warningCount?: infer V } ? V : never;
		readonly fileCount: T extends { fileCount?: infer V } ? V : never;
		readonly violations: T extends { violations?: infer V } ? V : never;
	};
	return [view.errorCount, view.warningCount, view.fileCount, view.violations] as [
		typeof view.errorCount,
		typeof view.warningCount,
		typeof view.fileCount,
		typeof view.violations,
	];
}
