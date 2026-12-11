// Tests for project config loading, validation, and exclusion integration
// Covers: discovery, merging, per-rule exclusions, error cases, scan integration
import { afterEach, describe, expect, it, mock } from "bun:test";
import { readRule, readScanResult, readViolation } from "../../scan/text/violation-view.ts";


// Clear mocks left by sibling test files (Bun shares one module cache per run).
mock.restore();
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { toRelativePosix } from "../paths/paths.ts";

// ?fresh: bypass cli.test.ts mock.module of ./config.ts and ./index.ts
const { loadProjectConfig } = (await import("./config.ts?fresh" as never)) as typeof import("./config.ts");
const { scanFile, scanFiles } = (await import("../../scan/text/index.ts?fresh" as never)) as typeof import("../../scan/text/index.ts");

function makeTempDir(): string {
	const dir = path.join(os.tmpdir(), `rv-config-test-${Date.now()}`);
	mkdirSync(dir, { recursive: true });
	return dir;
}

describe("loadProjectConfig", () => {
	let tmpDir: string;

	afterEach(() => {
		if (tmpDir) rmSync(tmpDir, { recursive: true, force: true });
	});

	it("returns empty object when no config file exists", async () => {
		tmpDir = path.join(os.tmpdir(), `rv-no-config-${Date.now()}`);
		mkdirSync(tmpDir, { recursive: true });
		const config = await loadProjectConfig(tmpDir);
		expect(config).toEqual({});
	});

	it("loads and returns valid config from startDir", async () => {
		tmpDir = path.join(os.tmpdir(), `rv-valid-${Date.now()}`);
		mkdirSync(tmpDir, { recursive: true });
		writeFileSync(
			path.join(tmpDir, "rule-validator.config.json"),
			JSON.stringify({ exclude: ["legacy/**", "src/generated/**"] }),
		);
		const config = await loadProjectConfig(tmpDir);
		expect(config.exclude).toEqual(["legacy/**", "src/generated/**"]);
	});

	it("loads per-rule exclusions", async () => {
		tmpDir = path.join(os.tmpdir(), `rv-rules-${Date.now()}`);
		mkdirSync(tmpDir, { recursive: true });
		writeFileSync(
			path.join(tmpDir, "rule-validator.config.json"),
			JSON.stringify({
				rules: {
					"no-non-null-assertion": { exclude: ["src/adapters/**"] },
				},
			}),
		);
		const config = await loadProjectConfig(tmpDir);
		expect(config.rules?.["no-non-null-assertion"]?.exclude).toEqual(["src/adapters/**"]);
	});

	it("discovers config by walking up toward fs root", async () => {
		tmpDir = path.join(os.tmpdir(), `rv-walk-${Date.now()}`);
		const subDir = path.join(tmpDir, "a", "b", "c");
		mkdirSync(subDir, { recursive: true });
		writeFileSync(
			path.join(tmpDir, "rule-validator.config.json"),
			JSON.stringify({ exclude: ["found/**"] }),
		);
		const config = await loadProjectConfig(subDir);
		expect(config.exclude).toEqual(["found/**"]);
	});

	it("throws a clear error for invalid JSON", async () => {
		tmpDir = path.join(os.tmpdir(), `rv-badjson-${Date.now()}`);
		mkdirSync(tmpDir, { recursive: true });
		writeFileSync(path.join(tmpDir, "rule-validator.config.json"), "{ not valid json }");
		await expect(loadProjectConfig(tmpDir)).rejects.toThrow("not valid JSON");
	});

	it("throws when the config file is a JSON array", async () => {
		tmpDir = path.join(os.tmpdir(), `rv-array-${Date.now()}`);
		mkdirSync(tmpDir, { recursive: true });
		writeFileSync(path.join(tmpDir, "rule-validator.config.json"), "[]");
		await expect(loadProjectConfig(tmpDir)).rejects.toThrow("invalid");
	});

	it("throws when rules is a JSON array", async () => {
		tmpDir = path.join(os.tmpdir(), `rv-rules-array-${Date.now()}`);
		mkdirSync(tmpDir, { recursive: true });
		writeFileSync(path.join(tmpDir, "rule-validator.config.json"), JSON.stringify({ rules: [] }));
		await expect(loadProjectConfig(tmpDir)).rejects.toThrow("invalid");
	});

	it("throws when the config has an unknown key", async () => {
		tmpDir = path.join(os.tmpdir(), `rv-typo-${Date.now()}`);
		mkdirSync(tmpDir, { recursive: true });
		writeFileSync(
			path.join(tmpDir, "rule-validator.config.json"),
			JSON.stringify({ excludes: ["legacy/**"] }),
		);
		await expect(loadProjectConfig(tmpDir)).rejects.toThrow("invalid");
	});

	it("throws a clear error for schema violations", async () => {
		tmpDir = path.join(os.tmpdir(), `rv-badschema-${Date.now()}`);
		mkdirSync(tmpDir, { recursive: true });
		writeFileSync(
			path.join(tmpDir, "rule-validator.config.json"),
			JSON.stringify({ exclude: "not-an-array" }),
		);
		await expect(loadProjectConfig(tmpDir)).rejects.toThrow("invalid");
	});
});

describe("config exclusion integration", () => {
	const testDir = path.join(process.cwd(), ".test-tmp");
	let fixtureDir: string;

	afterEach(() => {
		if (fixtureDir) rmSync(fixtureDir, { recursive: true, force: true });
	});

	it("per-rule exclude suppresses violations for that rule only", async () => {
		fixtureDir = path.join(testDir, `e2e-${Date.now()}`);
		mkdirSync(fixtureDir, { recursive: true });
		const fixturePath = path.join(fixtureDir, "target.ts");
		writeFileSync(
			fixturePath,
			'const a = "hello" as unknown as number;\nconst b = "x" + "y";\n',
		);
		const relPattern = toRelativePosix(fixturePath);
		const ruleExcludes = { "no-unknown-as-cast": { exclude: [relPattern] } };
		const violations = await scanFile(fixturePath, undefined, ruleExcludes);
		const ruleNames = violations.map((v) => readRule(readViolation(v)[0])[0]);
		expect(ruleNames).not.toContain("no-unknown-as-cast");
		expect(ruleNames).toContain("template-literals-only");
	});

	it("global exclude prevents file from being scanned at all", async () => {
		fixtureDir = path.join(testDir, `e2e-global-${Date.now()}`);
		const srcDir = path.join(fixtureDir, "src");
		mkdirSync(srcDir, { recursive: true });
		writeFileSync(path.join(srcDir, "target.ts"), 'const a = "hello" as unknown as number;\n');
		const relSrc = toRelativePosix(srcDir);
		const result = await scanFiles(`${relSrc}/**/*.ts`, { config: { exclude: [`${relSrc}/**`] } });
		expect(readScanResult(result)[0]).toBe(0);
	});
});
