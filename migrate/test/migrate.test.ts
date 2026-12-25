import { beforeEach, afterEach, describe, expect, it } from "bun:test";
import { mkdir, rm } from "node:fs/promises";
import { resolve } from "node:path";
import { applyPlan } from "../apply/apply.ts";
import { parseArgs } from "../cli.ts";
import { BACKUP_DIR, HOOK_PATH, WRAPPER_PATH } from "../plan/paths.ts";
import { buildPlan } from "../plan/build.ts";
import type { Action, Plan } from "../plan/types.ts";
import { formatJson, formatText } from "../report/format.ts";
import {
	createFixture,
	destroyFixture,
	EXPECTED_COMMAND,
	EXPECTED_VALIDATE,
	EXPECTED_WRAPPER_COMMAND,
	FIXTURE_FILES,
	writeConfig,
} from "./migrate.fixture.ts";
import { JSONC_EXTENDS, JSON_EXTENDS, TS_EXTENDS, TS_IMPORT } from "./migrate.expectations.ts";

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
			`const GATE = "${EXPECTED_COMMAND} 'scripts/vet.ts' 'scripts/vet.test.ts'";\nexport default GATE;\n`,
		);
	});

	it("writes a wrapper with no config flag", async () => {
		await applyOnce(root);
		const wrapper = await read(WRAPPER_PATH);
		expect(wrapper.includes("--config")).toBe(false);
		expect(wrapper.includes("--deny-warnings")).toBe(true);
		expect(wrapper.includes("src/a.ts")).toBe(false);
	});

	it("patches a .oxlintrc.json project, then stops changing it", async () => {
		await writeConfig(root, "json");
		const plan = await buildPlan(root);
		const action = rewriteFor(plan, ".oxlintrc.json");
		expect(action?.after).toContain(JSON_EXTENDS);
		await applyOnce(root);
		expect(await read(".oxlintrc.json")).toContain(JSON_EXTENDS);
		expect((await read("package.json")).includes("--config")).toBe(false);
		expect(rewriteFor(await buildPlan(root), ".oxlintrc.json")).toBeUndefined();
	});

	it("patches a .oxlintrc.jsonc project without losing comments", async () => {
		await writeConfig(root, "jsonc");
		const plan = await buildPlan(root);
		const action = rewriteFor(plan, ".oxlintrc.jsonc");
		expect(action?.after).toContain(JSONC_EXTENDS);
		await applyOnce(root);
		const patched = await read(".oxlintrc.jsonc");
		expect(patched).toContain(JSONC_EXTENDS);
		expect(patched).toContain("// Keep this comment.");
		expect(rewriteFor(await buildPlan(root), ".oxlintrc.jsonc")).toBeUndefined();
	});

	it("patches an oxlint.config.ts project with import and extends", async () => {
		await writeConfig(root, "ts");
		const plan = await buildPlan(root);
		const action = rewriteFor(plan, "oxlint.config.ts");
		expect(action?.after).toContain(TS_IMPORT);
		expect(action?.after).toContain(TS_EXTENDS);
		await applyOnce(root);
		const patched = await read("oxlint.config.ts");
		expect(patched).toContain(TS_IMPORT);
		expect(patched).toContain(TS_EXTENDS);
		expect(rewriteFor(await buildPlan(root), "oxlint.config.ts")).toBeUndefined();
	});

	it("creates a .oxlintrc.json when the project has no config", async () => {
		const plan = await buildPlan(root);
		const action = plan.actions.find((entry) => entry.kind === "write" && entry.path === ".oxlintrc.json");
		expect(action?.kind).toBe("write");
		await applyOnce(root);
		expect(await read(".oxlintrc.json")).toContain(JSON_EXTENDS);
	});

	it("flags an unparseable config and leaves it untouched", async () => {
		await Bun.write(resolve(root, ".oxlintrc.json"), "{ not json\n");
		const before = await read(".oxlintrc.json");
		const plan = await buildPlan(root);
		expect(plan.actions.some((action) => action.path === ".oxlintrc.json")).toBe(false);
		expect(
			plan.flags.some((flag) => flag.path === ".oxlintrc.json" && flag.detail === "unparseable config"),
		).toBe(true);
		const result = await applyOnce(root);
		expect(result.applied).not.toContain(".oxlintrc.json");
		expect(await read(".oxlintrc.json")).toBe(before);
	});

	it("flags an ambiguous config and writes neither", async () => {
		await writeConfig(root, "ambiguous");
		const before = { json: await read(".oxlintrc.json"), ts: await read("oxlint.config.ts") };
		const plan = await buildPlan(root);
		expect(plan.actions.some((action) => action.path === ".oxlintrc.json")).toBe(false);
		expect(plan.actions.some((action) => action.path === "oxlint.config.ts")).toBe(false);
		expect(plan.flags.some((flag) => flag.detail.includes("multiple consumer configs"))).toBe(true);
		await applyOnce(root);
		expect(await read(".oxlintrc.json")).toBe(before.json);
		expect(await read("oxlint.config.ts")).toBe(before.ts);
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
		const first = await applyOnce(root);
		const before = await snapshot(root);
		const manifestBefore = await read(`${BACKUP_DIR}/manifest.json`);
		const second = await applyOnce(root);
		expect(second.applied).toEqual([]);
		expect(second.rollback).toEqual(first.rollback);
		expect(await read(`${BACKUP_DIR}/manifest.json`)).toBe(manifestBefore);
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

	it("carries explicit files alongside a generated list", async () => {
		await Bun.write(
			resolve(root, "package.json"),
			`${JSON.stringify({
				scripts: { check: "rule-validator --files-from .gate-files.txt --files src/extra.ts" },
			})}\n`,
		);
		await applyOnce(root);
		const pkg = JSON.parse(await read("package.json")) as {
			readonly scripts: Readonly<Record<string, string>>;
		};
		expect(pkg.scripts.check).toBe(`bun ${WRAPPER_PATH} '.gate-files.txt' 'src/extra.ts'`);
	});

	it("persists recovery data before a later action fails", async () => {
		await Bun.write(resolve(root, "first.ts"), "original\n");
		await mkdir(resolve(root, "blocked"));
		const plan: Plan = {
			actions: [
				{ kind: "write", path: "first.ts", content: "migrated\n" },
				{ kind: "write", path: "blocked", content: "migrated\n" },
			],
			flags: [],
		};
		await expect(applyPlan(root, plan)).rejects.toThrow();
		const manifest = JSON.parse(await read(`${BACKUP_DIR}/manifest.json`)) as {
			readonly entries: readonly { readonly original: string; readonly backup: string }[];
		};
		const entry = manifest.entries.find((candidate) => candidate.original === "first.ts");
		expect(entry !== undefined && (await read(entry.backup))).toBe("original\n");
		expect((await read(`${BACKUP_DIR}/paths.txt`)).includes("first.ts")).toBe(true);
	});

	it("merges an existing recovery journal instead of overwriting it", async () => {
		const first = await applyOnce(root);
		await Bun.write(resolve(root, "later.ts"), "later\n");
		const second = await applyPlan(root, {
			actions: [{ kind: "write", path: "later.ts", content: "later-migrated\n" }],
			flags: [],
		});
		const manifest = JSON.parse(await read(`${BACKUP_DIR}/manifest.json`)) as {
			readonly entries: readonly { readonly original: string }[];
		};
		const originals = manifest.entries.map((entry) => entry.original);
		for (const entry of first.rollback) expect(originals).toContain(entry.original);
		expect(originals).toContain("later.ts");
		expect(second.applied).toContain("later.ts");
	});

	it("keeps the earliest backup when a path is migrated again", async () => {
		const actions: readonly Action[] = [{ kind: "write", path: "again.ts", content: "next\n" }];
		await Bun.write(resolve(root, "again.ts"), "original\n");
		await applyPlan(root, { actions, flags: [] });
		await applyPlan(root, { actions, flags: [] });
		const manifest = JSON.parse(await read(`${BACKUP_DIR}/manifest.json`)) as {
			readonly entries: readonly { readonly original: string; readonly backup: string }[];
		};
		const matches = manifest.entries.filter((entry) => entry.original === "again.ts");
		expect(matches.length).toBe(1);
		const entry = matches[0];
		expect(entry !== undefined && (await read(entry.backup))).toBe("original\n");
	});

	it("prints rollback commands for created files", async () => {
		const plan = await buildPlan(root);
		const result = await applyOnce(root);
		const text = formatText({ plan, result, dryRun: false });
		expect(text).toContain("Rollback:");
		expect(text).not.toContain("Rollback: nothing to undo.");
		expect(text).toContain(`rm '.oxlintrc.json'`);
		expect(text).toContain(`rm -rf '${BACKUP_DIR}'`);
	});

	it("single-quotes rollback paths so metacharacters stay literal", () => {
		const text = formatText({
			plan: { actions: [], flags: [] },
			result: {
				applied: [],
				skipped: [],
				created: [],
				rollback: [{ original: "a $(touch pwned).ts", backup: "backups/it's.ts" }],
			},
			dryRun: false,
		});
		expect(text).toContain(`cp 'backups/it'\\''s.ts' 'a $(touch pwned).ts'`);
		expect(text).not.toContain('"');
	});

	it("writes one wrapper action and backs up its pre-migration bytes", async () => {
		const original = "old gate\nrule-validator --files src/a.ts\n";
		await Bun.write(resolve(root, WRAPPER_PATH), original);
		const plan = await buildPlan(root);
		const wrapperActions = plan.actions.filter((action) => action.path === WRAPPER_PATH);
		expect(wrapperActions.length).toBe(1);
		expect(wrapperActions[0]?.kind).toBe("write");
		const result = await applyOnce(root);
		const backup = result.rollback.find((entry) => entry.original === WRAPPER_PATH);
		expect(backup !== undefined && (await read(backup.backup))).toBe(original);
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

function rewriteFor(
	plan: Plan,
	path: string,
): Extract<Action, { readonly kind: "rewrite" }> | undefined {
	const found = plan.actions.find((action) => action.path === path && action.kind === "rewrite");
	return found?.kind === "rewrite" ? found : undefined;
}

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
