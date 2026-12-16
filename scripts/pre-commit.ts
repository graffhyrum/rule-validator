import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { delimiter, join } from "node:path";
import { minimatch } from "minimatch";
import { appendMetric } from "./hooks/metrics.ts";

const GENERATED_EXCLUDES = ["benchmark/corpus/**", "benchmark/results/**"] as const;

const SELECTOR_SCHEMA = "ts-quality/file-selector/v1";
const FORMATTABLE = /\.(?:tsx?|jsx?|mjs|cjs|json|md|css|html|ya?ml|toml)$/;
const SOURCE = /\.(?:tsx?|jsx?|mts|cts|mjs|cjs)$/;
const STEPDOWN = /^(?:src|scripts)\/.*\.(?:tsx?|mts|cts)$/;

type Selection = {
	readonly schema: string;
	readonly files: readonly string[];
};

type Staged =
	| { readonly kind: "ok"; readonly files: readonly string[] }
	| { readonly kind: "failed"; readonly code: number };

export async function main(): Promise<number> {
	const started = Bun.nanoseconds();
	const partial = await partialPaths();
	if (partial.length > 0) {
		process.stderr.write(
			`pre-commit: stage the full file or leave it unstaged:\n${partial.join("\n")}\n`,
		);
		await record({ started, fileCount: 0, exitCode: 1, failedStep: "partial-stage" });
		return 1;
	}
	const selected = await selectStaged();
	if (selected.kind === "failed") {
		await record({ started, fileCount: 0, exitCode: selected.code, failedStep: "file-selector" });
		return selected.code;
	}
	const outcome = await checkFiles(selected.files);
	await record({
		started,
		fileCount: selected.files.length,
		exitCode: outcome.code,
		failedStep: outcome.failedStep,
	});
	return outcome.code;
}

async function checkFiles(files: readonly string[]): Promise<{
	readonly code: number;
	readonly failedStep: string | null;
}> {
	if (files.length === 0) return { code: 0, failedStep: null };
	const formatFiles = files.filter((file) => FORMATTABLE.test(file));
	const sourceFiles = files.filter((file) => SOURCE.test(file));
	const stepdownFiles = files.filter((file) => STEPDOWN.test(file));
	if (formatFiles.length > 0) {
		const hasTestFile = formatFiles.some((file) => /\.(?:test|spec)\./.test(file));
		const fmtCommand = hasTestFile
			? ["bun", "fmt", "--no-script", "--check"]
			: ["bun", "fmt", "--no-script", "--check", ...formatFiles];
		const code = await run(fmtCommand);
		if (code !== 0) return { code, failedStep: "fmt" };
	}
	if (sourceFiles.length > 0) {
		const code = await run([
			"bun",
			"lint",
			"--no-script",
			"--type-aware",
			"--config",
			"lint/.oxlintrc.json",
			...sourceFiles,
		]);
		if (code !== 0) return { code, failedStep: "lint" };
	}
	return checkLists(sourceFiles, stepdownFiles);
}

async function checkLists(
	sourceFiles: readonly string[],
	stepdownFiles: readonly string[],
): Promise<{ readonly code: number; readonly failedStep: string | null }> {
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

async function partialPaths(): Promise<string[]> {
	const proc = Bun.spawn(["git", "status", "--porcelain=v1"], {
		stdout: "pipe",
		stderr: "inherit",
	});
	const stdout = await new Response(proc.stdout).text();
	const code = await proc.exited;
	if (code !== 0) return [];
	return stdout.split("\n").filter(isPartial).map(porcelainPath);
}

function isPartial(line: string): boolean {
	if (line.length < 4) return false;
	return dirtyColumn(line[0] ?? " ") && dirtyColumn(line[1] ?? " ");
}

function dirtyColumn(column: string): boolean {
	return column !== " " && column !== "?";
}

function porcelainPath(line: string): string {
	return line.slice(3);
}

async function selectStaged(): Promise<Staged> {
	const proc = Bun.spawn(["file-selector", "--staged", "--format", "json"], {
		stdout: "pipe",
		stderr: "inherit",
		env: commandEnv(),
	});
	const stdout = await new Response(proc.stdout).text();
	const code = await proc.exited;
	if (code !== 0) return { kind: "failed", code };
	if (stdout.trim() === "") return { kind: "ok", files: [] };
	const parsed: unknown = JSON.parse(stdout);
	if (!isSelection(parsed)) {
		process.stderr.write("file-selector returned an unexpected document\n");
		return { kind: "failed", code: 2 };
	}
	return { kind: "ok", files: parsed.files };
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
}): Promise<void> {
	await appendMetric({
		timestamp: new Date().toISOString(),
		hook: "pre-commit",
		durationMs: Math.round((Bun.nanoseconds() - input.started) / 1_000_000),
		fileCount: input.fileCount,
		exitCode: input.exitCode,
		failedStep: input.failedStep,
	});
}

async function run(argv: readonly string[]): Promise<number> {
	const proc = Bun.spawn([...argv], {
		stdout: "inherit",
		stderr: "inherit",
		stdin: "inherit",
		env: commandEnv(),
	});
	return proc.exited;
}

function commandEnv(): NodeJS.ProcessEnv {
	const bin = join(process.cwd(), "node_modules", ".bin");
	return { ...process.env, PATH: `${bin}${delimiter}${process.env.PATH ?? ""}` };
}

function inScope(file: string): boolean {
	const posix = file.replaceAll("\\", "/");
	return !GENERATED_EXCLUDES.some((pattern) => minimatch(posix, pattern, { dot: true }));
}

if (import.meta.main) {
	process.exit(await main());
}
