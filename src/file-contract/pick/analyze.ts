import type { ProjectConfig } from "../../support/config/config.ts";
import { runAstRules, runAstRulesForFiles } from "../../scan/ast/ast-scan.ts";
import {
	combineRegexAndAstScanResults,
	type CombinedScanResult,
	readCombinedScanResult,
} from "../../scan/text/scan-dedup.ts";
import type { DisplayViolation, JsonViolation } from "../../scan/text/index.ts";
import { scanFiles, scanFilesList } from "../../scan/text/index.ts";
import { toRelativePosix } from "../../support/paths/paths.ts";
import type { FileSelection } from "./selection.ts";
import { discoverFullScanKeys } from "./selection.ts";

import { readFileSelection } from "./selection.ts";
import {
	readJsonViolation,
	readPrintableViolation,
	readPrintableViolationRule,
} from "../../scan/text/violation-view.ts";

export type PerFileScan = {
	reportKeys: string[];
	errorCountByFile: Map<string, number>;
	warningCount: number;
	combined: CombinedScanResult;
};

export async function runPerFileScan(
	selection: FileSelection,
	config: ProjectConfig,
	options: { json?: boolean; collectLegacyJson?: boolean },
): Promise<PerFileScan> {
	const json = options.json ?? options.collectLegacyJson ?? false;
	const reportKeys =
		readFileSelection(selection)[0] === "full"
			? await discoverFullScanKeys(readFileSelection(selection)[1])
			: [...readFileSelection(selection)[2]];
	const [regex, ast] = await Promise.all([
		readFileSelection(selection)[0] === "full"
			? scanFiles(readFileSelection(selection)[1], { json, config })
			: scanFilesList(reportKeys, { json, config }),
		readFileSelection(selection)[0] === "full"
			? runAstRules(readFileSelection(selection)[1], { json, config })
			: runAstRulesForFiles(reportKeys, { json, config }),
	]);
	const combined = combineRegexAndAstScanResults(regex, ast);
	const errorCountByFile = countErrorViolationsByFile(readCombinedScanResult(combined)[3]);
	return {
		reportKeys,
		errorCountByFile,
		warningCount: readCombinedScanResult(combined)[1],
		combined,
	};
}

function countErrorViolationsByFile(
	violations: JsonViolation[] | DisplayViolation[],
): Map<string, number> {
	const map = new Map<string, number>();
	for (const v of violations) {
		const file = toRelativePosix(readJsonViolation(v)[0]);
		const severity =
			"severity" in v
				? readJsonViolation(v)[4]
				: readPrintableViolationRule(readPrintableViolation(v)[2])[1];
		if (severity !== "error") continue;
		map.set(file, (map.get(file) ?? 0) + 1);
	}
	return map;
}

export function readPerFileScan<T>(value: T) {
	const view = value as {
		readonly reportKeys: T extends { reportKeys?: infer V } ? V : never;
		readonly errorCountByFile: T extends { errorCountByFile?: infer V } ? V : never;
		readonly combined: T extends { combined?: infer V } ? V : never;
	};
	return [view.reportKeys, view.errorCountByFile, view.combined] as [
		typeof view.reportKeys,
		typeof view.errorCountByFile,
		typeof view.combined,
	];
}
