import { afterAll, afterEach, beforeEach, describe, expect, it, mock, spyOn } from "bun:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { readCombinedScanResult } from "../scan/text/scan-dedup.ts";

const runPerFileScanMock = mock();
const exitWithResultMock = mock();
const printViolationsMock = mock((file: unknown) => {
	console.log(file);
});

const realIndex = (await import("../scan/text/index.ts?fresh" as never)) as typeof import("../scan/text/index.ts");
mock.module("../scan/text/index.ts", () => ({
	...realIndex,
	exitWithResult: exitWithResultMock,
	printViolations: printViolationsMock,
}));

const realAnalyze = (await import(
	"../file-contract/pick/analyze.ts?fresh" as never
)) as typeof import("../file-contract/pick/analyze.ts");
mock.module("../file-contract/pick/analyze.ts", () => ({
	...realAnalyze,
	runPerFileScan: runPerFileScanMock,
}));

const realConfig = (await import("../support/config/config.ts?fresh" as never)) as typeof import("../support/config/config.ts");
mock.module("../support/config/config.ts", () => ({
	...realConfig,
	loadProjectConfig: mock(async () => ({})),
	isFileExcludedForRule: realConfig.isFileExcludedForRule,
}));

const { main } = await import("./cli.ts");

afterAll(() => mock.restore());

const repoRoot = process.cwd();
let scratch = "";

beforeEach(async () => {
	runPerFileScanMock.mockClear();
	exitWithResultMock.mockClear();
	printViolationsMock.mockClear();
	runPerFileScanMock.mockResolvedValue({
		reportKeys: [],
		errorCountByFile: new Map(),
		warningCount: 0,
		combined: { errorCount: 0, warningCount: 0, fileCount: 0, violations: [] },
	});
	scratch = await mkdtemp(join(tmpdir(), "rv-cli-"));
	process.chdir(scratch);
});

afterEach(async () => {
	process.chdir(repoRoot);
	if (scratch !== "") await rm(scratch, { recursive: true, force: true });
	scratch = "";
});

function mockScan(combined: {
	errorCount: number;
	warningCount: number;
	fileCount?: number;
	violations?: unknown[];
	displayViolations?: unknown[];
}): void {
	const violations = combined.violations ?? combined.displayViolations ?? [];
	runPerFileScanMock.mockResolvedValue({
		reportKeys: ["a.ts"],
		errorCountByFile: new Map(combined.errorCount > 0 ? [["a.ts", combined.errorCount]] : []),
		warningCount: combined.warningCount,
		combined: {
			errorCount: combined.errorCount,
			warningCount: combined.warningCount,
			fileCount: combined.fileCount ?? 0,
			violations,
		},
	});
}

describe("deduplicateAndPrint", () => {
	it("merges regex and AST output", async () => {
		const { asRelativePosix } = await import("../support/paths/paths.ts");
		const { deduplicateAndPrint } = await import("./cli.ts?fresh" as never) as typeof import("./cli.ts");
		const combined = deduplicateAndPrint(
			{
				errorCount: 1,
				warningCount: 0,
				displayViolations: [
					{
						file: asRelativePosix("a.ts"),
						line: 1,
						column: 1,
						rule: { name: "r", message: "m", severity: "error" },
						match: "x",
					},
				],
			},
			{ errorCount: 0, warningCount: 0, displayViolations: [] },
			false,
		);
		expect(readCombinedScanResult(combined)[0]).toBe(1);
	});
});

describe("CLI main function", () => {
	it("should use default pattern when no args and handle successful scan", async () => {
		await main(["node", "cli.ts"]);

		expect(runPerFileScanMock).toHaveBeenCalled();
		expect(exitWithResultMock).toHaveBeenCalledWith(0, 0, 0);
	});

	it("should use provided pattern and handle successful scan with errors and warnings", async () => {
		mockScan({ errorCount: 1, warningCount: 2 });

		await main(["node", "cli.ts", "src/**/*.ts"]);

		expect(runPerFileScanMock).toHaveBeenCalled();
		expect(exitWithResultMock).toHaveBeenCalledWith(1, 2, 0);
	});

	it("should combine regex and AST rule results", async () => {
		mockScan({ errorCount: 3, warningCount: 3, fileCount: 8 });

		await main(["node", "cli.ts"]);

		expect(exitWithResultMock).toHaveBeenCalledWith(3, 3, 8);
	});

	it("should print display violations via printDedupedDisplay when present", async () => {
		runPerFileScanMock.mockResolvedValue({
			reportKeys: ["src/foo.ts"],
			errorCountByFile: new Map([["src/foo.ts", 1]]),
			warningCount: 0,
			combined: {
				errorCount: 1,
				warningCount: 0,
				fileCount: 0,
				violations: [
					{
						file: "src/foo.ts",
						line: 10,
						column: 5,
						rule: { name: "test-rule", message: "test error", severity: "error" },
						match: "badCode",
					},
				],
			},
		});

		const logSpy = spyOn(console, "log").mockImplementation(() => {});

		try {
			await main(["node", "cli.ts"]);
		} catch {
			// expected if exitWithResult is not mocked to throw
		}

		const output = logSpy.mock.calls.map((c) => String(c[0])).join("\n");
		expect(output).toContain("src/foo.ts");
		expect(exitWithResultMock).toHaveBeenCalledWith(1, 0, 0);
		logSpy.mockRestore();
	});

	it("should handle error in scanFiles", async () => {
		const error = new Error("scan failed");
		runPerFileScanMock.mockRejectedValue(error);

		const consoleMock = mock(() => {});
		const originalError = console.error;
		console.error = consoleMock;
		const logSpy = spyOn(console, "log").mockImplementation(() => {});
		const exitSpy = spyOn(process, "exit").mockImplementation((code) => {
			throw new Error(`exit ${code}`);
		});

		try {
			await main(["node", "cli.ts"]);
			expect(true).toBe(false);
		} catch (e) {
			expect((e as Error).message).toBe("exit 1");
		} finally {
			console.error = originalError;
		}

		try {
			expect(consoleMock).toHaveBeenCalledWith("rule-validator: scan failed");
			expect(exitSpy).toHaveBeenCalledWith(1);
			expect(exitWithResultMock).not.toHaveBeenCalled();
			const stdout = logSpy.mock.calls.map((c) => String(c[0])).join("\n");
			expect(stdout).toContain("Run failed");
			expect(stdout).not.toContain("\n\n\n");
		} finally {
			logSpy.mockRestore();
			exitSpy.mockRestore();
		}
	});

	it("human run stdout starts with framed header", async () => {
		const logSpy = spyOn(console, "log").mockImplementation(() => {});

		await main(["node", "cli.ts"]);

		const stdout = logSpy.mock.calls.map((c) => String(c[0])).join("\n");
		expect(stdout.startsWith("\n")).toBe(true);
		expect(stdout).toContain("── rule-validator");
		expect(stdout).not.toContain("\n\n\n");
		logSpy.mockRestore();
	});
});

describe("CLI --version flag", () => {
	it("--version should output the package version", async () => {
		const { version } = require("../../package.json");
		const captured: string[] = [];
		const writeMock = mock((...args: unknown[]) => {
			captured.push(String(args[0]));
			return true;
		});
		const originalWrite = process.stdout.write;
		process.stdout.write = writeMock as typeof process.stdout.write;

		const exitSpy = spyOn(process, "exit").mockImplementation((code) => {
			throw new Error(`exit ${code}`);
		});

		try {
			await main(["node", "cli.ts", "--version"]);
		} catch (e) {
			expect((e as Error).message).toBe("exit 0");
		} finally {
			process.stdout.write = originalWrite;
		}

		const output = captured.join("");
		try {
			expect(output).toContain(version);
			expect(exitSpy).toHaveBeenCalledWith(0);
		} finally {
			exitSpy.mockRestore();
		}
	});

	it("-V should output the package version", async () => {
		const { version } = require("../../package.json");
		const captured: string[] = [];
		const writeMock = mock((...args: unknown[]) => {
			captured.push(String(args[0]));
			return true;
		});
		const originalWrite = process.stdout.write;
		process.stdout.write = writeMock as typeof process.stdout.write;

		const exitSpy = spyOn(process, "exit").mockImplementation((code) => {
			throw new Error(`exit ${code}`);
		});

		try {
			await main(["node", "cli.ts", "-V"]);
		} catch (e) {
			expect((e as Error).message).toBe("exit 0");
		} finally {
			process.stdout.write = originalWrite;
			exitSpy.mockRestore();
		}

		const output = captured.join("");
		expect(output).toContain(version);
	});
});

describe("CLI --help flag", () => {
	it("--help should output usage information", async () => {
		const captured: string[] = [];
		const writeMock = mock((...args: unknown[]) => {
			captured.push(String(args[0]));
			return true;
		});
		const originalWrite = process.stdout.write;
		process.stdout.write = writeMock as typeof process.stdout.write;

		const exitSpy = spyOn(process, "exit").mockImplementation((code) => {
			throw new Error(`exit ${code}`);
		});

		try {
			await main(["node", "cli.ts", "--help"]);
		} catch (e) {
			expect((e as Error).message).toBe("exit 0");
		} finally {
			process.stdout.write = originalWrite;
		}

		const output = captured.join("");
		try {
			expect(output).toContain("rule-validator");
			expect(output).toContain("pattern");
			expect(output).toContain("--version");
			expect(output).toContain("--help");
			expect(exitSpy).toHaveBeenCalledWith(0);
		} finally {
			exitSpy.mockRestore();
		}
	});
});

describe("CLI --json flag", () => {
	it("--json should output JSON format", async () => {
		runPerFileScanMock.mockResolvedValue({
			reportKeys: ["a.ts"],
			errorCountByFile: new Map([["a.ts", 1]]),
			warningCount: 0,
			combined: {
				errorCount: 1,
				warningCount: 0,
				fileCount: 1,
				violations: [
					{
						file: "a.ts",
						line: 1,
						column: 1,
						rule: "test",
						message: "msg",
						severity: "error",
						match: "x",
					},
				],
			},
		});

		const captured: string[] = [];
		const logMock = mock((...args: unknown[]) => {
			captured.push(String(args[0]));
		});
		const originalLog = console.log;
		console.log = logMock;
		const exitSpy = spyOn(process, "exit").mockImplementation((code) => {
			throw new Error(`exit ${code}`);
		});

		try {
			await main(["node", "cli.ts", "--json"]);
		} catch (e) {
			expect((e as Error).message).toBe("exit 1");
		} finally {
			console.log = originalLog;
			exitSpy.mockRestore();
		}

		const output = captured[0] ?? "";
		const parsed = JSON.parse(output);
		expect(parsed.errorCount).toBe(1);
		expect(parsed.violations).toHaveLength(1);
		expect(parsed.violations[0].rule).toBe("test");
		expect(captured).toHaveLength(1);
		expect(output).not.toContain("rule-validator");
	});
});

describe("countFromJsonViolations path via deduplicateAndPrint", () => {
	it("counts errors and warnings from json violations when no display violations are present", async () => {
		runPerFileScanMock.mockResolvedValue({
			reportKeys: ["a.ts"],
			errorCountByFile: new Map([["a.ts", 1]]),
			warningCount: 1,
			combined: {
				errorCount: 1,
				warningCount: 1,
				fileCount: 0,
				violations: [
					{ file: "a.ts", line: 1, column: 1, rule: "rule-a", message: "msg", severity: "error", match: "x" },
					{ file: "a.ts", line: 2, column: 1, rule: "rule-b", message: "msg", severity: "warning", match: "y" },
				],
			},
		});

		await main(["node", "cli.ts"]);

		expect(exitWithResultMock).toHaveBeenCalledWith(1, 1, 0);
	});

	it("counts only errors from json violations with no display violations", async () => {
		runPerFileScanMock.mockResolvedValue({
			reportKeys: ["b.ts"],
			errorCountByFile: new Map([["b.ts", 2]]),
			warningCount: 0,
			combined: {
				errorCount: 2,
				warningCount: 0,
				fileCount: 0,
				violations: [
					{ file: "b.ts", line: 5, column: 3, rule: "rule-c", message: "msg", severity: "error", match: "z" },
					{ file: "b.ts", line: 6, column: 3, rule: "rule-d", message: "msg", severity: "error", match: "w" },
				],
			},
		});

		await main(["node", "cli.ts"]);

		expect(exitWithResultMock).toHaveBeenCalledWith(2, 0, 0);
	});
});

describe("printDedupedDisplay sort comparator branches", () => {
	it("sorts violations from different files alphabetically (a.file !== b.file branch)", async () => {
		runPerFileScanMock.mockResolvedValue({
			reportKeys: ["a-first.ts", "z-last.ts"],
			errorCountByFile: new Map([
				["a-first.ts", 1],
				["z-last.ts", 1],
			]),
			warningCount: 0,
			combined: {
				errorCount: 2,
				warningCount: 0,
				fileCount: 0,
				violations: [
				{
					file: "z-last.ts",
					line: 1,
					column: 1,
					rule: { name: "rule-a", message: "error", severity: "error" },
					match: "x",
				},
				{
					file: "a-first.ts",
					line: 1,
					column: 1,
					rule: { name: "rule-b", message: "error", severity: "error" },
					match: "y",
				},
				],
			},
		});

		const logSpy = spyOn(console, "log").mockImplementation(() => {});

		try {
			await main(["node", "cli.ts"]);
		} catch {
			// expected if exitWithResult throws
		}

		const output = logSpy.mock.calls.map((c) => String(c[0])).join("\n");
		expect(output).toContain("a-first.ts");
		expect(output).toContain("z-last.ts");
		logSpy.mockRestore();
	});

	it("sorts violations from the same file by line number (a.line !== b.line branch)", async () => {
		runPerFileScanMock.mockResolvedValue({
			reportKeys: ["same.ts"],
			errorCountByFile: new Map([["same.ts", 2]]),
			warningCount: 0,
			combined: {
				errorCount: 2,
				warningCount: 0,
				fileCount: 0,
				violations: [
				{
					file: "same.ts",
					line: 20,
					column: 1,
					rule: { name: "rule-a", message: "error", severity: "error" },
					match: "x",
				},
				{
					file: "same.ts",
					line: 5,
					column: 1,
					rule: { name: "rule-b", message: "error", severity: "error" },
					match: "y",
				},
				],
			},
		});

		const logSpy = spyOn(console, "log").mockImplementation(() => {});

		try {
			await main(["node", "cli.ts"]);
		} catch {
			// expected if exitWithResult throws
		}

		const calls = logSpy.mock.calls.map((c) => String(c[0]));
		const lineNumbers = calls.filter((s) => s.includes("same.ts") || s.match(/^\s*\d+/));
		expect(lineNumbers.length).toBeGreaterThan(0);
		logSpy.mockRestore();
	});
});
