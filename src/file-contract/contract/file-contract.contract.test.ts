import { afterEach, beforeEach, describe, expect, it, spyOn } from "bun:test";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { main } from "../../cli/cli.ts";

const CLI = ["bun", "cli.ts"] as const;
const EXIT_SENTINEL = "cli-exit";

const cleanSource = `export const value = 1;
`;

const dirtySource = `const a = document.getElementById("app")!;
const b = document.getElementById("b")!;
export { a, b };
`;

const dirtyOneSource = `const a = document.getElementById("a")!;
export { a };
`;

type Report = {
	files: Array<{ path: string; violations: number; baseline: number; status: string }>;
};

type CliResult = { exitCode: number; stdout: string; stderr: string };

function baselinePath(root: string): string {
	return path.join(root, ".quality", "rule-validator-baseline.json");
}

function parseReport(stdout: string): Report {
	return JSON.parse(stdout) as Report;
}

async function runCli(args: string[], stdinText?: string): Promise<CliResult> {
	let exitCode: number | undefined;
	const stdout: string[] = [];
	const stderr: string[] = [];
	const exitSpy = spyOn(process, "exit").mockImplementation((code) => {
		if (exitCode === undefined && typeof code === "number") exitCode = code;
		throw new Error(EXIT_SENTINEL);
	});
	const logSpy = spyOn(console, "log").mockImplementation((...parts: unknown[]) => {
		stdout.push(parts.map(String).join(" "));
	});
	const errorSpy = spyOn(console, "error").mockImplementation((...parts: unknown[]) => {
		stderr.push(parts.map(String).join(" "));
	});

	const originalStream = Bun.stdin.stream;
	if (stdinText !== undefined) {
		const bytes = new TextEncoder().encode(stdinText);
		let delivered = false;
		Bun.stdin.stream = () =>
			({
				getReader: () => ({
					read: async () => {
						if (delivered) return { done: true as const, value: undefined };
						delivered = true;
						return { done: false as const, value: bytes };
					},
				}),
			}) as ReturnType<typeof Bun.stdin.stream>;
	}

	try {
		await main([...CLI, ...args]);
	} catch (error) {
		if (!(error instanceof Error) || error.message !== EXIT_SENTINEL) throw error;
	} finally {
		Bun.stdin.stream = originalStream;
		errorSpy.mockRestore();
		logSpy.mockRestore();
		exitSpy.mockRestore();
	}

	if (exitCode === undefined) throw new Error("cli did not call process.exit");
	return { exitCode, stdout: stdout.join("\n"), stderr: stderr.join("\n") };
}

describe("CLI file-scoped contract", () => {
	let root: string;
	const previousCwd = process.cwd();

	beforeEach(async () => {
		root = await mkdtemp(path.join(os.tmpdir(), "rv-contract-"));
		await mkdir(path.join(root, "src"), { recursive: true });
		await writeFile(path.join(root, "src", "clean.ts"), cleanSource);
		await writeFile(path.join(root, "src", "dirty-a.ts"), dirtySource);
		await writeFile(path.join(root, "src", "dirty-b.ts"), dirtySource);
		process.chdir(root);
	});

	afterEach(async () => {
		process.chdir(previousCwd);
		await rm(root, { recursive: true, force: true });
	});

	it("exit 1: an empty --files-from list scans the full tree", async () => {
		const result = await runCli(["--report", "json", "--files-from", "-"], "");

		expect(result.exitCode).toBe(1);
		expect(parseReport(result.stdout).files.map((file) => file.path)).toEqual([
			"src/clean.ts",
			"src/dirty-a.ts",
			"src/dirty-b.ts",
		]);
	});

	it("exit 1: a scoped file with violations", async () => {
		const result = await runCli(["--report", "json", "--files", "src/dirty-a.ts"]);

		expect(result.exitCode).toBe(1);
		expect(parseReport(result.stdout).files).toEqual([
			{ path: "src/dirty-a.ts", violations: 2, baseline: 0, status: "fail" },
		]);
	});

	it("exit 0: a scoped file without violations", async () => {
		const result = await runCli(["--report", "json", "--files", "src/clean.ts"]);

		expect(result.exitCode).toBe(0);
		expect(parseReport(result.stdout).files).toEqual([
			{ path: "src/clean.ts", violations: 0, baseline: 0, status: "ok" },
		]);
	});

	it("exit 0: --seed writes a baseline of the violating files", async () => {
		const result = await runCli(["--seed"]);

		expect(result.exitCode).toBe(0);
		expect(JSON.parse(await readFile(baselinePath(root), "utf8"))).toEqual({
			version: 1,
			files: { "src/dirty-a.ts": 2, "src/dirty-b.ts": 2 },
		});
	});

	it("exit 2: --seed with a baseline already present", async () => {
		await mkdir(path.dirname(baselinePath(root)), { recursive: true });
		await writeFile(baselinePath(root), `${JSON.stringify({ version: 1, files: {} })}\n`);

		const result = await runCli(["--seed"]);

		expect(result.exitCode).toBe(2);
	});

	it("exit 0: --update-baseline shrinks a stored count", async () => {
		await writeFile(path.join(root, "src", "dirty-a.ts"), dirtyOneSource);
		await mkdir(path.dirname(baselinePath(root)), { recursive: true });
		await writeFile(
			baselinePath(root),
			`${JSON.stringify({ version: 1, files: { "src/dirty-a.ts": 2, "src/dirty-b.ts": 2 } })}\n`,
		);

		const result = await runCli([
			"--report",
			"json",
			"--files",
			"src/dirty-a.ts",
			"--update-baseline",
		]);

		expect(result.exitCode).toBe(0);
		expect(JSON.parse(await readFile(baselinePath(root), "utf8"))).toEqual({
			version: 1,
			files: { "src/dirty-a.ts": 1, "src/dirty-b.ts": 2 },
		});
	});

	it("exit 2: --update-baseline without a baseline file", async () => {
		const result = await runCli(["--report", "json", "--update-baseline"]);

		expect(result.exitCode).toBe(2);
		expect(result.stdout).toBe("");
	});

	it("exit 0: a legacy pattern with no matches", async () => {
		const result = await runCli(["--report", "json", "src/no-match-*.ts"]);

		expect(result.exitCode).toBe(0);
		expect(parseReport(result.stdout).files).toEqual([]);
	});

	it("exit 2: doctor with file-scoped flags", async () => {
		const result = await runCli(["doctor", "--files", "src/clean.ts"]);

		expect(result.exitCode).toBe(2);
		expect(result.stdout).toBe("");
	});
});
