import { afterEach, beforeEach, describe, expect, it } from "bun:test";
import { mkdtemp, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";

const CLI = path.join(import.meta.dir, "..", "..", "cli", "cli.ts");

const dirtySource = `const a = document.getElementById("app")!;
const b = document.getElementById("b")!;
export { a, b };
`;

const dirtyThreeSource = `const a = document.getElementById("a")!;
const b = document.getElementById("b")!;
const c = document.getElementById("c")!;
export { a, b, c };
`;

const dirtyOneSource = `const a = document.getElementById("a")!;
export { a };
`;

const cleanSource = `export const value = 1;
`;

type RunResult = { exitCode: number; stdout: string; stderr: string };

async function runRuleValidator(
	cwd: string,
	args: string[],
	stdin?: string,
): Promise<RunResult> {
	const proc = Bun.spawn({
		cmd: ["bun", "run", CLI, ...args],
		cwd,
		env: { ...process.env, NO_COLOR: "1" },
		stdin: stdin === undefined ? "ignore" : new Blob([stdin]),
		stdout: "pipe",
		stderr: "pipe",
	});
	const [exitCode, stdout, stderr] = await Promise.all([
		proc.exited,
		new Response(proc.stdout).text(),
		new Response(proc.stderr).text(),
	]);
	return { exitCode, stdout, stderr };
}

async function initProject(root: string): Promise<void> {
	await mkdir(path.join(root, "src"), { recursive: true });
	await writeFile(path.join(root, "src", "clean.ts"), cleanSource);
	await writeFile(path.join(root, "src", "dirty-a.ts"), dirtySource);
	await writeFile(path.join(root, "src", "dirty-b.ts"), dirtySource);
}

function parseReport(stdout: string) {
	return JSON.parse(stdout) as {
		schema: string;
		tool: string;
		exitCode: number;
		ok: boolean;
		files: Array<{ path: string; violations: number; baseline: number; status: string }>;
		totals: { files: number; violations: number; failed: number };
	};
}

describe("file-scoped contract", () => {
	let root: string;
	const previousCwd = process.cwd();

	beforeEach(async () => {
		root = await mkdtemp(path.join(os.tmpdir(), "rv-contract-"));
		await initProject(root);
	});

	afterEach(async () => {
		process.chdir(previousCwd);
		await rm(root, { recursive: true, force: true });
	});

	it("full scan matches itself and empty files-from stdin", async () => {
		const full = await runRuleValidator(root, ["--report", "json"]);
		const emptyList = await runRuleValidator(root, ["--report", "json", "--files-from", "-"], "");
		const fullReport = parseReport(full.stdout);
		const emptyReport = parseReport(emptyList.stdout);
		expect(emptyList.exitCode).toBe(full.exitCode);
		expect(emptyReport.exitCode).toBe(fullReport.exitCode);
		expect(emptyReport.files.map((f) => f.path).sort()).toEqual(fullReport.files.map((f) => f.path).sort());
	});

	it("scoped --files only reports the selected file", async () => {
		const dirtyOne = await runRuleValidator(root, [
			"--report",
			"json",
			"--files",
			"src/dirty-a.ts",
		]);
		const cleanOnly = await runRuleValidator(root, ["--report", "json", "--files", "src/clean.ts"]);
		const dirtyReport = parseReport(dirtyOne.stdout);
		const cleanReport = parseReport(cleanOnly.stdout);
		expect(dirtyOne.exitCode).toBe(1);
		expect(dirtyReport.totals.failed).toBe(1);
		expect(dirtyReport.files.some((f) => f.path === "src/dirty-b.ts")).toBe(false);
		expect(cleanOnly.exitCode).toBe(0);
		expect(cleanReport.files.some((f) => f.path.includes("dirty"))).toBe(false);
	});

	it("accepts a 2000-line files-from list on stdin", async () => {
		const lines: string[] = [];
		for (let i = 0; i < 1998; i++) lines.push(`src/clean.ts`);
		lines.push("src/does-not-exist.ts");
		lines.push("README.md");
		const stdin = `${lines.join("\n")}\n`;
		const many = await runRuleValidator(root, ["--report", "json", "--files-from", "-"], stdin);
		const single = await runRuleValidator(root, ["--report", "json", "--files", "src/clean.ts"]);
		const manyReport = parseReport(many.stdout);
		expect(many.exitCode).toBe(single.exitCode);
		expect(manyReport.files).toHaveLength(1);
		expect(manyReport.files[0]?.path).toBe("src/clean.ts");
	});

	it("missing-only scoped list exits 0 with files []", async () => {
		const missing = await runRuleValidator(root, [
			"--report",
			"json",
			"--files",
			"src/does-not-exist.ts",
		]);
		const report = parseReport(missing.stdout);
		expect(missing.exitCode).toBe(0);
		expect(report.files).toEqual([]);
	});

	describe("shrink-only baseline", () => {
		let baselinePath: string;

		beforeEach(async () => {
			baselinePath = path.join(root, ".quality", "rule-validator-baseline.json");
			await mkdir(path.dirname(baselinePath), { recursive: true });
			await writeFile(
				baselinePath,
				`${JSON.stringify({ version: 1, files: { "src/dirty-a.ts": 2, "src/dirty-b.ts": 2 } }, null, 2)}\n`,
			);
		});

		it("at baseline count passes without updating the file", async () => {
			const run = await runRuleValidator(root, ["--report", "json", "--files", "src/dirty-a.ts", "--baseline", baselinePath]);
			const report = parseReport(run.stdout);
			expect(run.exitCode).toBe(0);
			expect(report.files[0]?.status).toBe("ok");
			expect(report.files[0]?.baseline).toBe(2);
		});

		it("above baseline fails and does not write on --update-baseline", async () => {
			await writeFile(path.join(root, "src", "dirty-a.ts"), dirtyThreeSource);
			const before = await readFile(baselinePath, "utf8");
			const run = await runRuleValidator(root, [
				"--report",
				"json",
				"--files",
				"src/dirty-a.ts",
				"--baseline",
				baselinePath,
				"--update-baseline",
			]);
			expect(run.exitCode).toBe(1);
			expect(parseReport(run.stdout).files[0]?.status).toBe("fail");
			expect(await readFile(baselinePath, "utf8")).toBe(before);
		});

		it("below baseline passes without update and shrinks with --update-baseline", async () => {
			await writeFile(path.join(root, "src", "dirty-a.ts"), dirtyOneSource);
			const without = await runRuleValidator(root, [
				"--report",
				"json",
				"--files",
				"src/dirty-a.ts",
				"--baseline",
				baselinePath,
			]);
			expect(without.exitCode).toBe(0);
			expect(JSON.parse(await readFile(baselinePath, "utf8")).files["src/dirty-a.ts"]).toBe(2);

			const withUpdate = await runRuleValidator(root, [
				"--report",
				"json",
				"--files",
				"src/dirty-a.ts",
				"--baseline",
				baselinePath,
				"--update-baseline",
			]);
			expect(withUpdate.exitCode).toBe(0);
			expect(JSON.parse(await readFile(baselinePath, "utf8")).files["src/dirty-a.ts"]).toBe(1);
		});

		it("new violating file fails and is not added on update", async () => {
			await writeFile(path.join(root, "src", "c.ts"), dirtyOneSource);
			const before = await readFile(baselinePath, "utf8");
			const run = await runRuleValidator(root, [
				"--report",
				"json",
				"--files",
				"src/c.ts",
				"--baseline",
				baselinePath,
				"--update-baseline",
			]);
			expect(run.exitCode).toBe(1);
			expect(await readFile(baselinePath, "utf8")).toBe(before);
		});

		it("new clean file passes with no new key", async () => {
			const run = await runRuleValidator(root, ["--report", "json", "--files", "src/clean.ts", "--baseline", baselinePath]);
			expect(run.exitCode).toBe(0);
			expect(JSON.parse(await readFile(baselinePath, "utf8")).files["src/clean.ts"]).toBeUndefined();
		});

		it("carries rename in memory and on --update-baseline", async () => {
			await writeFile(baselinePath, `{"version":1,"files":{"old.ts":2}}\n`);
			await writeFile(path.join(root, "src", "new.ts"), dirtySource);
			const renameMap = path.join(root, "renames.txt");
			await writeFile(renameMap, `old.ts\tsrc/new.ts\n`);

			const check = await runRuleValidator(root, [
				"--report",
				"json",
				"--files",
				"src/new.ts",
				"--renames-from",
				renameMap,
				"--baseline",
				baselinePath,
			]);
			expect(check.exitCode).toBe(0);
			expect(parseReport(check.stdout).files[0]?.baseline).toBe(2);
			expect(await readFile(baselinePath, "utf8")).toContain("old.ts");

			const update = await runRuleValidator(root, [
				"--report",
				"json",
				"--files",
				"src/new.ts",
				"--renames-from",
				renameMap,
				"--baseline",
				baselinePath,
				"--update-baseline",
			]);
			expect(update.exitCode).toBe(0);
			const text = await readFile(baselinePath, "utf8");
			expect(text).toContain("src/new.ts");
			expect(text).not.toContain("old.ts");
		});

		it("rename with too many violations fails without writing", async () => {
			await writeFile(baselinePath, `{"version":1,"files":{"old.ts":2}}\n`);
			await writeFile(path.join(root, "src", "new.ts"), dirtyThreeSource);
			const renameMap = path.join(root, "renames.txt");
			await writeFile(renameMap, `old.ts\tsrc/new.ts\n`);
			const before = await readFile(baselinePath, "utf8");
			const run = await runRuleValidator(root, [
				"--report",
				"json",
				"--files",
				"src/new.ts",
				"--renames-from",
				renameMap,
				"--baseline",
				baselinePath,
				"--update-baseline",
			]);
			expect(run.exitCode).toBe(1);
			expect(await readFile(baselinePath, "utf8")).toBe(before);
		});

		it("partial --update-baseline keeps unselected keys", async () => {
			await writeFile(path.join(root, "src", "dirty-a.ts"), dirtyOneSource);
			await runRuleValidator(root, [
				"--report",
				"json",
				"--files",
				"src/dirty-a.ts",
				"--baseline",
				baselinePath,
				"--update-baseline",
			]);
			const parsed = JSON.parse(await readFile(baselinePath, "utf8")) as { files: Record<string, number> };
			expect(parsed.files["src/dirty-b.ts"]).toBe(2);
			expect(parsed.files["src/dirty-a.ts"]).toBe(1);
		});

		it("full --update-baseline drops keys for deleted files", async () => {
			await rm(path.join(root, "src", "dirty-b.ts"));
			const run = await runRuleValidator(root, ["--report", "json", "--baseline", baselinePath, "--update-baseline"]);
			expect(run.exitCode).toBe(0);
			const parsed = JSON.parse(await readFile(baselinePath, "utf8")) as { files: Record<string, number> };
			expect(parsed.files["src/dirty-b.ts"]).toBeUndefined();
		});

		it("--seed writes a baseline and exits 0", async () => {
			await rm(baselinePath, { force: true });
			const run = await runRuleValidator(root, ["--seed"]);
			expect(run.exitCode).toBe(0);
			const parsed = JSON.parse(await readFile(baselinePath, "utf8")) as { files: Record<string, number> };
			expect(Object.keys(parsed.files).length).toBeGreaterThan(0);
		});

		it("--seed exits 2 when the baseline exists", async () => {
			const run = await runRuleValidator(root, ["--seed"]);
			expect(run.exitCode).toBe(2);
		});

		it("--seed with --files exits 2", async () => {
			await rm(baselinePath);
			const run = await runRuleValidator(root, ["--seed", "--files", "src/clean.ts"]);
			expect(run.exitCode).toBe(2);
		});

		it("--update-baseline without a baseline file exits 2", async () => {
			await rm(baselinePath);
			const run = await runRuleValidator(root, ["--report", "json", "--update-baseline"]);
			expect(run.exitCode).toBe(2);
			expect(run.stdout).toBe("");
		});
	});

	it("legacy pattern with zero matches stays scoped and empty", async () => {
		const run = await runRuleValidator(root, ["--report", "json", "src/no-match-*.ts"]);
		const report = parseReport(run.stdout);
		expect(run.exitCode).toBe(0);
		expect(report.files).toEqual([]);
	});

	it("unlisted file violations do not fail a scoped run", async () => {
		await writeFile(path.join(root, "src", "hidden-dirty.ts"), dirtySource);
		const baselinePath = path.join(root, ".quality", "rule-validator-baseline.json");
		await mkdir(path.dirname(baselinePath), { recursive: true });
		await writeFile(baselinePath, `{"version":1,"files":{"src/clean.ts":0}}\n`);
		const scoped = await runRuleValidator(root, [
			"--report",
			"json",
			"--files",
			"src/clean.ts",
			"--baseline",
			baselinePath,
		]);
		expect(scoped.exitCode).toBe(0);
	});

	it("doctor rejects contract flags with exit 2", async () => {
		const doctor = await runRuleValidator(root, ["doctor", "--files", "src/clean.ts"]);
		expect(doctor.exitCode).toBe(2);
	});

	it("rejects --report json together with --json", async () => {
		const both = await runRuleValidator(root, ["--report", "json", "--json"]);
		expect(both.exitCode).toBe(2);
		expect(both.stdout).toBe("");
	});
});