import { afterEach, describe, expect, it } from "bun:test";
import { mkdtemp, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { readBaselineFile } from "./baseline.ts";
import { evaluateAgainstBaseline , readEvaluateResult} from "./evaluate.ts";
import { BASELINE_VERSION, type BaselineDocument , readBaselineDocument, QUALITY_REPORT_SCHEMA} from "./types.ts";

let dir = "";

afterEach(async () => {
	if (dir !== "") await rm(dir, { recursive: true, force: true });
	dir = "";
});

describe("evaluateAgainstBaseline", () => {
	it("returns the exit code without writing when update and seed are off", async () => {
		const result = await evaluateAgainstBaseline({
			baselineOnDisk: null,
			effectiveBaseline: null,
			reportKeys: ["a.ts"],
			errorCountByFile: new Map([["a.ts", 1]]),
			updateBaseline: false,
			seed: false,
			fullScan: false,
			baselinePath: "unused.json",
		});
		expect(readEvaluateResult(result)[0]).toBe(1);
		expect(readEvaluateResult(result)[2]).toBeUndefined();
	});

	it("ignores violations for files outside the report", async () => {
		const result = await evaluateAgainstBaseline({
			baselineOnDisk: null,
			effectiveBaseline: null,
			reportKeys: ["a.ts"],
			errorCountByFile: new Map([
				["a.ts", 0],
				["hidden.ts", 3],
			]),
			updateBaseline: false,
			seed: false,
			fullScan: false,
			baselinePath: "unused.json",
		});

		expect(readEvaluateResult(result)[0]).toBe(0);
		expect(readEvaluateResult(result)[1]).toEqual({
			schema: QUALITY_REPORT_SCHEMA,
			tool: "rule-validator",
			exitCode: 0,
			ok: true,
			files: [{ path: "a.ts", violations: 0, baseline: 0, status: "ok" }],
			totals: { files: 1, violations: 0, failed: 0 },
		});
	});

	it("seeds a baseline from the current counts", async () => {
		const result = await evaluateAgainstBaseline({
			baselineOnDisk: null,
			effectiveBaseline: null,
			reportKeys: ["a.ts"],
			errorCountByFile: new Map([["a.ts", 2]]),
			updateBaseline: false,
			seed: true,
			fullScan: true,
			baselinePath: "unused.json",
		});
		expect(readEvaluateResult(result)[0]).toBe(0);
		expect((() => { const _v = readEvaluateResult(result)[2]; return _v == null ? undefined : readBaselineDocument(_v)[0]; })()?.["a.ts"]).toBe(2);
	});

	it("shrinks stored counts, keeps an equal count, and drops cleared files", async () => {
		dir = await mkdtemp(path.join(os.tmpdir(), "rv-evaluate-"));
		const baselinePath = path.join(dir, "baseline.json");
		const baseline: BaselineDocument = {
			version: BASELINE_VERSION,
			files: { "a.ts": 5, "same.ts": 2, "gone.ts": 3 },
		};
		const result = await evaluateAgainstBaseline({
			baselineOnDisk: baseline,
			effectiveBaseline: baseline,
			reportKeys: ["a.ts", "same.ts", "clear.ts"],
			errorCountByFile: new Map([
				["a.ts", 2],
				["same.ts", 2],
				["clear.ts", 0],
			]),
			updateBaseline: true,
			seed: false,
			fullScan: true,
			baselinePath,
		});
		expect(readEvaluateResult(result)[0]).toBe(0);
		const written = await readBaselineFile(baselinePath);
		expect((() => { const _v = written; return _v == null ? undefined : readBaselineDocument(_v)[0]; })()).toEqual({ "a.ts": 2, "same.ts": 2 });
	});

	it("does not write when a file exceeds its baseline", async () => {
		dir = await mkdtemp(path.join(os.tmpdir(), "rv-evaluate-"));
		const baselinePath = path.join(dir, "baseline.json");
		const baseline: BaselineDocument = { version: BASELINE_VERSION, files: { "a.ts": 1 } };
		const result = await evaluateAgainstBaseline({
			baselineOnDisk: baseline,
			effectiveBaseline: baseline,
			reportKeys: ["a.ts"],
			errorCountByFile: new Map([["a.ts", 4]]),
			updateBaseline: true,
			seed: false,
			fullScan: false,
			baselinePath,
		});
		expect(readEvaluateResult(result)[0]).toBe(1);
		expect(await Bun.file(baselinePath).exists()).toBe(false);
	});

	it("leaves keys outside the report when the scan is not full", async () => {
		dir = await mkdtemp(path.join(os.tmpdir(), "rv-evaluate-"));
		const baselinePath = path.join(dir, "baseline.json");
		const baseline: BaselineDocument = {
			version: BASELINE_VERSION,
			files: { "a.ts": 3, "kept.ts": 1 },
		};
		const result = await evaluateAgainstBaseline({
			baselineOnDisk: baseline,
			effectiveBaseline: baseline,
			reportKeys: ["a.ts"],
			errorCountByFile: new Map([["a.ts", 1]]),
			updateBaseline: true,
			seed: false,
			fullScan: false,
			baselinePath,
		});
		expect(readEvaluateResult(result)[0]).toBe(0);
		const written = await readBaselineFile(baselinePath);
		expect((() => { const _v = written; return _v == null ? undefined : readBaselineDocument(_v)[0]; })()).toEqual({ "a.ts": 1, "kept.ts": 1 });
	});
});
