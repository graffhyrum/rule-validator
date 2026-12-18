import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { minimatch } from "minimatch";
import { spawn } from "../adapters/process/command.ts";
import { elapsedMs } from "../adapters/process/time.ts";
import { appendMetric } from "../adapters/reporting/metrics.ts";

const GENERATED_EXCLUDES = ["benchmark/corpus/**", "benchmark/results/**"] as const;

const SELECTOR_SCHEMA = "ts-quality/file-selector/v1";
const FORMATTABLE = /\.(?:tsx?|jsx?|mjs|cjs|json|md|css|html|ya?ml|toml)$/;
const SOURCE = /\.(?:tsx?|jsx?|mts|cts|mjs|cjs)$/;
const STEPDOWN = /^(?:src|quality-gate|git-hooks)\/.*\.(?:tsx?|mts|cts)$/;

type Selection = {
	readonly schema: string;
	readonly files: readonly string[];
};

export async function main() {
	const started = Bun.nanoseconds();

	const partial = partialPaths(await statusPorcelain());

	if (partial.length > 0) {
		process.stderr.write(
			`pre-commit: stage the full file or leave it unstaged:\n${partial.join("\n")}\n`,
		);

		await record({ started, fileCount: 0, exitCode: 1, failedStep: "partial-stage" });

		return 1;
	}

	const selected = await selectStaged();

	if (selected.kind() === "failed") {
		await record({ started, fileCount: 0, exitCode: selected.code(), failedStep: "file-selector" });

		return selected.code();
	}

	const outcome = await checkFiles(selected.files());

	await record({
		started,
		fileCount: selected.files().length,
		exitCode: outcome.code,
		failedStep: outcome.failedStep,
	});

	return outcome.code;
}

async function checkFiles(files: readonly string[]) {
	if (files.length === 0) return { code: 0, failedStep: null };

	const checks = decideChecks(files);

	if (checks.formatFiles().length > 0) {
		const fmtCommand = checks.hasTestFile()
			? ["bun", "fmt", "--no-script", "--check"]
			: ["bun", "fmt", "--no-script", "--check", ...checks.formatFiles()];

		const code = await run(fmtCommand);

		if (code !== 0) return { code, failedStep: "fmt" };
	}

	if (checks.sourceFiles().length > 0) {
		const code = await run([
			"bun",
			"lint",
			"--no-script",
			"--type-aware",
			"--config",
			"lint/.oxlintrc.json",
			...checks.sourceFiles(),
		]);

		if (code !== 0) return { code, failedStep: "lint" };
	}

	return checkLists(checks.sourceFiles(), checks.stepdownFiles());
}

async function checkLists(sourceFiles: readonly string[], stepdownFiles: readonly string[]) {
	if (sourceFiles.length === 0 && stepdownFiles.length === 0) return { code: 0, failedStep: null };

	const dir = await mkdtemp(join(tmpdir(), "pre-commit-"));

	try {
		const scanned = sourceFiles.filter(inScope);

		if (scanned.length > 0) {
			const code = await run([
				"bun",
				"lint",
				"--no-script",
				"--config",
				"lint/.oxlintrc.json",
				...scanned,
			]);

			if (code !== 0) return { code, failedStep: "rules" };
		}

		if (stepdownFiles.length > 0) {
			const list = join(dir, "stepdown.txt");

			await Bun.write(list, `${stepdownFiles.join("\n")}\n`);

			const code = await run(["stepdown-rule", "analyze", "--files-from", list]);

			if (code !== 0) return { code, failedStep: "stepdown" };
		}
	} finally {
		await rm(dir, { recursive: true, force: true });
	}

	return { code: 0, failedStep: null };
}

async function statusPorcelain() {
	const proc = spawn(["git", "status", "--porcelain=v1"], {
		stdout: "pipe",
		stderr: "inherit",
	});

	const stdout = await new Response(proc.stdout).text();

	const code = await proc.exited;

	if (code !== 0) return "";

	return stdout;
}

export function partialPaths(porcelainText: string) {
	return porcelainText.split("\n").filter(isPartial).map(porcelainPath);
}

async function selectStaged() {
	const proc = spawn(["file-selector", "--staged", "--format", "json"], {
		stdout: "pipe",
		stderr: "inherit",
		env: undefined,
	});

	const stdout = await new Response(proc.stdout).text();

	const code = await proc.exited;

	if (code !== 0) return failedSelection(code);

	const selected = readSelection(stdout);

	if (selected.kind() === "failed") {
		process.stderr.write("file-selector returned an unexpected document\n");
	}

	return selected;
}

export function readSelection(stdout: string) {
	let kind: "ok" | "failed" = "ok";
	let files: readonly string[] = [];
	let code = 0;

	if (stdout.trim() !== "") {
		const parsed: unknown = JSON.parse(stdout);

		if (!isSelection(parsed)) {
			kind = "failed";
			code = 2;
		} else {
			files = parsed.files;
		}
	}

	return {
		kind: (): "ok" | "failed" => kind,
		files: (): readonly string[] => files,
		code: (): number => code,
	};
}

export function decideChecks(files: readonly string[]) {
	const formatFiles = files.filter((file) => FORMATTABLE.test(file));
	const sourceFiles = files.filter((file) => SOURCE.test(file));
	const stepdownFiles = files.filter((file) => STEPDOWN.test(file));
	const hasTestFile = formatFiles.some((file) => /\.(?:test|spec)\./.test(file));

	return {
		formatFiles: (): readonly string[] => formatFiles,
		sourceFiles: (): readonly string[] => sourceFiles,
		stepdownFiles: (): readonly string[] => stepdownFiles,
		hasTestFile: (): boolean => hasTestFile,
	};
}

function failedSelection(code: number) {
	return {
		kind: (): "ok" | "failed" => "failed",
		files: (): readonly string[] => [],
		code: (): number => code,
	};
}

function isPartial(line: string) {
	if (line.length < 4) return false;

	return dirtyColumn(line[0] ?? " ") && dirtyColumn(line[1] ?? " ");
}

function porcelainPath(line: string) {
	return line.slice(3);
}

function dirtyColumn(column: string) {
	return column !== " " && column !== "?";
}

function isSelection(value: unknown): value is Selection {
	if (typeof value !== "object" || value === null) return false;

	if (!("schema" in value) || !("files" in value)) return false;

	const schema = value.schema;
	const files = value.files;

	return (
		schema === SELECTOR_SCHEMA &&
		Array.isArray(files) &&
		files.every((file) => typeof file === "string")
	);
}

async function record(input: {
	readonly started: number;
	readonly fileCount: number;
	readonly exitCode: number;
	readonly failedStep: string | null;
}) {
	await appendMetric({
		timestamp: new Date().toISOString(),
		hook: "pre-commit",
		durationMs: Math.round(elapsedMs(input.started)),
		fileCount: input.fileCount,
		exitCode: input.exitCode,
		failedStep: input.failedStep,
	});
}

async function run(argv: readonly string[]) {
	const proc = spawn(argv, {
		stdout: "inherit",
		stderr: "inherit",
		stdin: "inherit",
		env: undefined,
	});

	return proc.exited;
}

function inScope(file: string) {
	const posix = file.replaceAll("\\", "/");

	return !GENERATED_EXCLUDES.some((pattern) => minimatch(posix, pattern, { dot: true }));
}

if (import.meta.main) {
	process.exit(await main());
}
