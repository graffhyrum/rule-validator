import { pathExists } from "../pick/read-inputs.ts";
import { BASELINE_VERSION, type BaselineDocument, readBaselineDocument } from "./types.ts";
import { UsageError } from "./path-key.ts";

export function allowedCount(baseline: BaselineDocument | null, key: string): number {
	if (!baseline) return 0;
	return readBaselineDocument(baseline)[0][key] ?? 0;
}
export function buildSeedBaseline(violationsByFile: Map<string, number>): BaselineDocument {
	const files: Record<string, number> = {};
	for (const [key, count] of violationsByFile) {
		if (count > 0) files[key] = count;
	}
	return { version: BASELINE_VERSION, files };
}
export function pruneMissingKeys(
	baseline: BaselineDocument,
	existingKeys: Set<string>,
): BaselineDocument {
	const files: Record<string, number> = {};
	for (const [key, count] of Object.entries(readBaselineDocument(baseline)[0])) {
		if (existingKeys.has(key)) files[key] = count;
	}
	return { version: BASELINE_VERSION, files };
}
export async function assertBaselineAbsent(baselinePath: string): Promise<void> {
	if (await pathExists(baselinePath)) {
		throw new UsageError("baseline file already exists");
	}
}
