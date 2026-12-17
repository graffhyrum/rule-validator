import { runCommandStep } from "../report/capture.ts";
import type { StepOutcome } from "../step/step-result.ts";

const FUNCTION_THRESHOLD = 90;
const LINE_THRESHOLD = 60;

export type CoverageTarget = {
	readonly lcovPath: string;
	readonly sourceGlob: string;
	readonly excludePatterns: readonly string[];
	readonly extraFiles: readonly string[];
};

export type CommandSpec = {
	readonly argv: readonly string[];
	readonly env?: Readonly<Record<string, string | undefined>>;
};

export const COVERAGE_TARGET: CoverageTarget = {
	lcovPath: "coverage/lcov.info",
	sourceGlob: "lint/*.ts",
	excludePatterns: ["**/*.test.ts", "**/*.d.ts", "**/__fixtures__/**"],
	extraFiles: [],
};

export const COVERAGE_TEST_COMMAND: CommandSpec = {
	argv: ["bun", "test", "--coverage", "--coverage-reporter=lcov"],
	env: { AGENT: "1" },
};

export const CRAP4TS_COMMAND: CommandSpec = {
	argv: [
		"crap4ts",
		"-c",
		COVERAGE_TARGET.lcovPath,
		"-f",
		"lcov",
		"--include",
		COVERAGE_TARGET.sourceGlob,
		"--exclude",
		`{${COVERAGE_TARGET.excludePatterns.join(",")}}`,
		"--quiet",
	],
};

const sourceMatcher = new Bun.Glob(COVERAGE_TARGET.sourceGlob);
const excludeMatchers = COVERAGE_TARGET.excludePatterns.map((pattern) => new Bun.Glob(pattern));
const extraGatedFiles: ReadonlySet<string> = new Set(COVERAGE_TARGET.extraFiles);

export async function runCoverageTests(signal?: AbortSignal): Promise<StepOutcome> {
	return runCommandStep(COVERAGE_TEST_COMMAND.argv, {
		env: COVERAGE_TEST_COMMAND.env,
		signal,
	});
}

export async function runCrap4ts(signal?: AbortSignal): Promise<StepOutcome> {
	return runCommandStep(CRAP4TS_COMMAND.argv, { signal });
}

export async function checkCoverageThreshold(signal?: AbortSignal): Promise<StepOutcome> {
	if (signal?.aborted) {
		return { kind: "cancelled", stdout: "", stderr: "" };
	}
	const lcovFile = Bun.file(COVERAGE_TARGET.lcovPath);
	if (!(await lcovFile.exists())) {
		return {
			kind: "failed",
			exitCode: 1,
			stdout: "",
			stderr: `coverage threshold failed: ${COVERAGE_TARGET.lcovPath} is missing\n`,
		};
	}
	const lcovText = await lcovFile.text();
	if (signal?.aborted) {
		return { kind: "cancelled", stdout: "", stderr: "" };
	}
	const sources = await listEligibleSources();
	if (signal?.aborted) {
		return { kind: "cancelled", stdout: "", stderr: "" };
	}
	const failures = evaluateCoverage(lcovText, sources);
	if (failures.length === 0) {
		return { kind: "passed" };
	}
	return {
		kind: "failed",
		exitCode: 1,
		stdout: "",
		stderr: `coverage threshold failed\n${failures.join("\n")}\n`,
	};
}

async function listEligibleSources(): Promise<readonly string[]> {
	const found: string[] = [];
	for await (const file of sourceMatcher.scan(".")) {
		const path = normalizePath(file);
		if (!isGatedFile(path)) continue;
		found.push(path);
	}
	await Promise.all(
		[...extraGatedFiles].map(async (extra) => {
			if (await Bun.file(extra).exists()) found.push(extra);
		}),
	);
	return found;
}

export function evaluateCoverage(lcovText: string, sources: readonly string[]): string[] {
	const gatedSources = sources.map(normalizePath).filter(isGatedFile);
	if (gatedSources.length === 0) return ["no eligible source files"];
	const records = parseLcov(lcovText);
	const missing = missingRecords(records, gatedSources);
	const low = records
		.filter((file) => isGatedFile(normalizePath(file.path)))
		.flatMap(failureForFile);
	return [...missing, ...low];
}

function isGatedFile(file: string): boolean {
	const path = normalizePath(file);
	if (excludeMatchers.some((matcher) => matcher.match(path))) return false;
	if (extraGatedFiles.has(path)) return true;
	return sourceMatcher.match(path);
}

function missingRecords(files: readonly FileCoverage[], sources: readonly string[]): string[] {
	const covered = coveredPaths(files);
	return sources.filter((source) => !covered.has(source)).map(missingMessage);
}

function coveredPaths(files: readonly FileCoverage[]): ReadonlySet<string> {
	return new Set(files.map((file) => normalizePath(file.path)));
}

function missingMessage(source: string): string {
	return `${source}: no coverage record`;
}

function failureForFile(file: FileCoverage): string[] {
	const path = normalizePath(file.path);
	const functions = percent(file.functionsHit, file.functionsFound);
	const lines = percent(file.linesHit, file.linesFound);
	if (functions >= FUNCTION_THRESHOLD && lines >= LINE_THRESHOLD) return [];
	return [
		`${path}: ${functions.toFixed(1)}% functions (threshold ${FUNCTION_THRESHOLD}%), ${lines.toFixed(1)}% lines (threshold ${LINE_THRESHOLD}%)`,
	];
}

function normalizePath(file: string): string {
	const slash = file.replaceAll("\\", "/");
	const cwd = `${process.cwd().replaceAll("\\", "/")}/`;
	const relative = slash.startsWith(cwd) ? slash.slice(cwd.length) : slash;
	if (relative.startsWith("./")) return relative.slice(2);
	return relative;
}

function percent(hit: number, found: number): number {
	if (found === 0) return 100;
	return (hit / found) * 100;
}

type FileCoverage = {
	readonly path: string;
	readonly functionsFound: number;
	readonly functionsHit: number;
	readonly linesFound: number;
	readonly linesHit: number;
};

function parseLcov(text: string): readonly FileCoverage[] {
	return text.split("end_of_record").flatMap(parseRecord);
}

function parseRecord(record: string): readonly FileCoverage[] {
	const path = readField(record, "SF:");
	if (path === undefined) return [];
	return [
		{
			path,
			functionsFound: readCount(record, "FNF:"),
			functionsHit: readCount(record, "FNH:"),
			linesFound: readCount(record, "LF:"),
			linesHit: readCount(record, "LH:"),
		},
	];
}

function readCount(record: string, prefix: string): number {
	const raw = readField(record, prefix);
	if (raw === undefined) return 0;
	const value = Number.parseInt(raw, 10);
	if (Number.isNaN(value)) return 0;
	return value;
}

function readField(record: string, prefix: string): string | undefined {
	for (const line of record.split("\n")) {
		if (line.startsWith(prefix)) return line.slice(prefix.length).trim();
	}
	return undefined;
}
