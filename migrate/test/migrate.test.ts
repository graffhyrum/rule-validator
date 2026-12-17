import { beforeEach, afterEach, describe, expect, it } from "bun:test";
import { rm } from "node:fs/promises";
import { resolve } from "node:path";
import { applyPlan } from "../apply/apply.ts";
import { parseArgs } from "../cli.ts";
import { BACKUP_DIR, CONFIG_PATH, HOOK_PATH, WRAPPER_PATH } from "../plan/constants.ts";
import { buildPlan } from "../plan/build.ts";
import { formatJson, formatText } from "../report/format.ts";
import {
	createFixture,
	destroyFixture,
	EXPECTED_COMMAND,
	EXPECTED_VALIDATE,
	EXPECTED_WRAPPER_COMMAND,
	FIXTURE_FILES,
} from "./fixture.ts";

describe("rule-validator migrate", () => {
	let root: string;

	beforeEach(async () => {
		root = await createFixture();
	});

	afterEach(async () => {
		await destroyFixture(root);
	});

	it("dry run renders a plan and writes nothing", async () => {
		const before = await snapshot(root);
		const plan = await buildPlan(root);
		formatText({ plan, result: undefined, dryRun: true });
		formatJson({ plan, result: undefined, dryRun: true });
		expect(await snapshot(root)).toEqual(before);
		expect(await exists(WRAPPER_PATH)).toBe(false);
		expect(await exists(`${BACKUP_DIR}/manifest.json`)).toBe(false);
	});

	it("dry run JSON reports no applied paths", async () => {
		const plan = await buildPlan(root);
		const json = JSON.parse(formatJson({ plan, result: undefined, dryRun: true })) as {
			readonly applied: readonly string[];
			readonly actions: readonly unknown[];
		};
		expect(json.applied).toEqual([]);
		expect(json.actions.length).toBeGreaterThan(0);
	});

	it("rewrites a package script with explicit test files", async () => {
		await applyOnce(root);
		const pkg = JSON.parse(await read("package.json")) as {
			readonly scripts: Readonly<Record<string, string>>;
		};
		expect(pkg.scripts.validate).toBe(EXPECTED_VALIDATE);
	});

	it("rewrites a generated list into the wrapper command", async () => {
		await applyOnce(root);
		const pkg = JSON.parse(await read("package.json")) as {
			readonly scripts: Readonly<Record<string, string>>;
		};
		expect(pkg.scripts.check).toBe(EXPECTED_WRAPPER_COMMAND);
	});

	it("leaves an unconvertible JSON report script untouched", async () => {
		await applyOnce(root);
		const pkg = JSON.parse(await read("package.json")) as {
			readonly scripts: Readonly<Record<string, string>>;
		};
		expect(pkg.scripts.report).toBe("rule-validator --report json --files src/a.ts");
	});

	it("rewrites a TypeScript gate command without dropping tests", async () => {
		await applyOnce(root);
		expect(await read("scripts/validate.ts")).toBe(
			`const GATE = "${EXPECTED_COMMAND} scripts/vet.ts scripts/vet.test.ts";\nexport default GATE;\n`,
		);
	});

	it("writes a wrapper that uses the installed config", async () => {
		await applyOnce(root);
		const wrapper = await read(WRAPPER_PATH);
		expect(wrapper.includes(CONFIG_PATH)).toBe(true);
		expect(wrapper.includes("src/a.ts")).toBe(false);
	});

	it("merges both shipped hooks and keeps the stop hook", async () => {
		await applyOnce(root);
		const hooks = JSON.parse(await read(".cursor/hooks.json")) as {
			readonly hooks: Readonly<Record<string, readonly unknown[]>>;
		};
		expect(hooks.hooks.postToolUse).toContainEqual({ command: `bun ${HOOK_PATH}`, matcher: "Write" });
		expect(hooks.hooks.afterFileEdit).toContainEqual({ command: `bun ${HOOK_PATH}` });
		expect(hooks.hooks.stop).toEqual([{ command: "bun run vet --quiet" }]);
	});

	it("moves config and baseline into the backup tree", async () => {
		await applyOnce(root);
		expect(await exists("rule-validator.config.json")).toBe(false);
		expect(await exists(".quality/rule-validator-baseline.json")).toBe(false);
		expect(await exists(`${BACKUP_DIR}/backup/rule-validator.config.json`)).toBe(true);
	});

	it("flags baselines and JSON reports without guessing", async () => {
		const plan = await buildPlan(root);
		const details = plan.flags.map((flag) => flag.detail).join("\n");
		expect(details.includes("--report json")).toBe(true);
		expect(details.includes("baseline debt policy was not converted")).toBe(true);
		expect(details.includes("exclusions were not converted")).toBe(true);
	});

	it("second apply is a no-op with no new backups", async () => {
		await applyOnce(root);
		const before = await snapshot(root);
		const second = await applyOnce(root);
		expect(second.applied).toEqual([]);
		expect(second.rollback).toEqual([]);
		expect(await snapshot(root)).toEqual(before);
	});

	it("rollback restores byte-identical files", async () => {
		await applyOnce(root);
		const manifest = JSON.parse(await read(`${BACKUP_DIR}/manifest.json`)) as {
			readonly entries: readonly { readonly original: string; readonly backup: string }[];
			readonly created: readonly string[];
		};
		for (const entry of manifest.entries) {
			await Bun.write(resolve(root, entry.original), await bytes(entry.backup));
		}
		for (const path of manifest.created) await rm(resolve(root, path));
		await rm(resolve(root, BACKUP_DIR), { recursive: true, force: true });
		expect(await snapshot(root)).toEqual(Object.fromEntries(Object.entries(FIXTURE_FILES)));
	});

	it("parseArgs accepts the bunx subcommand token", () => {
		expect(parseArgs(["migrate", "--dry-run", "--format", "json"])).toEqual({
			dryRun: true,
			json: true,
			help: false,
			root: ".",
			error: null,
		});
	});

	async function read(path: string): Promise<string> {
		return Bun.file(resolve(root, path)).text();
	}

	async function bytes(path: string): Promise<ArrayBuffer> {
		return Bun.file(resolve(root, path)).arrayBuffer();
	}

	async function exists(path: string): Promise<boolean> {
		return Bun.file(resolve(root, path)).exists();
	}
});

async function applyOnce(root: string) {
	return applyPlan(root, await buildPlan(root));
}

async function snapshot(root: string): Promise<Record<string, string>> {
	const files: Record<string, string> = {};
	for (const path of Object.keys(FIXTURE_FILES)) {
		const file = Bun.file(resolve(root, path));
		files[path] = (await file.exists()) ? await file.text() : "<missing>";
	}
	return files;
}
