import { afterEach, beforeEach, describe, expect, it, spyOn } from "bun:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { deduplicateAndPrint, main } from "./cli.ts";
import { asRelativePosix } from "../support/paths/paths.ts";
import { readCombinedScanResult } from "../scan/text/scan-dedup.ts";

const repoRoot = process.cwd();
let scratch = "";

describe("cli coverage", () => {
	beforeEach(async () => {
		scratch = await mkdtemp(join(tmpdir(), "rv-cli-coverage-"));
		process.chdir(scratch);
	});

	afterEach(async () => {
		process.chdir(repoRoot);
		if (scratch !== "") await rm(scratch, { recursive: true, force: true });
		scratch = "";
	});
	it("deduplicateAndPrint counts json violations when display is empty", () => {
		const merged = deduplicateAndPrint(
			{
				errorCount: 1,
				warningCount: 1,
				violations: [
					{
						file: asRelativePosix("a.ts"),
						line: 1,
						column: 1,
						rule: "r1",
						message: "m",
						severity: "error",
						match: "x",
					},
				],
			},
			{
				errorCount: 0,
				warningCount: 1,
				violations: [
					{
						file: asRelativePosix("b.ts"),
						line: 2,
						column: 2,
						rule: "r2",
						message: "m",
						severity: "warning",
						match: "y",
					},
				],
			},
			false,
		);
		expect(readCombinedScanResult(merged)[0]).toBe(1);
		expect(readCombinedScanResult(merged)[1]).toBe(1);
	});

	it("rejects dual stdin contract sources", async () => {
		const spy = spyOn(process, "exit").mockImplementation((exitCode) => {
			expect(exitCode).toBe(2);
			throw new Error("exit");
		});
		try {
			await main(["bun", "cli.ts", "--files-from", "-", "--renames-from", "-"]);
		} catch (error) {
			if (!(error instanceof Error) || error.message !== "exit") throw error;
		} finally {
			spy.mockRestore();
		}
	});

	it("rejects seed with update-baseline", async () => {
		const spy = spyOn(process, "exit").mockImplementation((exitCode) => {
			expect(exitCode).toBe(2);
			throw new Error("exit");
		});
		try {
			await main(["bun", "cli.ts", "--seed", "--update-baseline"]);
		} catch (error) {
			if (!(error instanceof Error) || error.message !== "exit") throw error;
		} finally {
			spy.mockRestore();
		}
	});
	it("rejects incompatible seed flags", async () => {
		const spy = spyOn(process, "exit").mockImplementation((exitCode) => {
			expect(exitCode).toBe(2);
			throw new Error("exit");
		});
		try {
			await main(["bun", "cli.ts", "--seed", "--files", "a.ts"]);
		} catch (error) {
			if (!(error instanceof Error) || error.message !== "exit") throw error;
		} finally {
			spy.mockRestore();
		}
	});

	it("rejects unsupported --report format", async () => {
		const spy = spyOn(process, "exit").mockImplementation((exitCode) => {
			expect(exitCode).toBe(2);
			throw new Error("exit");
		});
		try {
			await main(["bun", "cli.ts", "--report", "human"]);
		} catch (error) {
			if (!(error instanceof Error) || error.message !== "exit") throw error;
		} finally {
			spy.mockRestore();
		}
	});

	it("rejects incompatible json flags", async () => {
		const spy = spyOn(process, "exit").mockImplementation((exitCode) => {
			expect(exitCode).toBe(2);
			throw new Error("exit");
		});
		try {
			await main(["bun", "cli.ts", "--report", "json", "--json"]);
		} catch (error) {
			if (!(error instanceof Error) || error.message !== "exit") throw error;
		} finally {
			spy.mockRestore();
		}
	});
});