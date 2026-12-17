/** Check that the rule pack finds exactly the rules expected in the corpus. */
import { relative, resolve } from "node:path";
import { CANONICAL_RULE_IDS } from "./rule-ids.ts";

const ROOT = resolve(import.meta.dir, "..");

const files = (await Bun.file(resolve(ROOT, "benchmark/corpus/files.txt")).text())
	.split(/\r?\n/)
	.filter((line) => line.length > 0);
const manifest = JSON.parse(
	await Bun.file(resolve(ROOT, "benchmark/corpus/manifest.json")).text(),
) as { files: Record<string, { rules: string[] }> };

const run = Bun.spawnSync(
	["bunx", "oxlint", "-c", "lint/.oxlintrc.json", "--format", "json", ...files],
	{ cwd: ROOT, stdout: "pipe", stderr: "pipe" },
);
if (run.exitCode !== 0 && run.exitCode !== 1) {
	throw new Error(new TextDecoder().decode(run.stderr));
}
const report = JSON.parse(new TextDecoder().decode(run.stdout)) as {
	diagnostics: Array<{ code: string; filename: string }>;
};

const expected = new Set<string>();
for (const [file, entry] of Object.entries(manifest.files)) {
	for (const rule of entry.rules) expected.add(`${file}|${rule}`);
}
const actual = new Set<string>();
for (const diagnostic of report.diagnostics) {
	const rule = CANONICAL_RULE_IDS[diagnostic.code];
	if (rule === undefined) throw new Error(`unexpected rule id ${diagnostic.code}`);
	actual.add(`${manifestPath(diagnostic.filename)}|${rule}`);
}

function manifestPath(filename: string): string {
	const path = filename.startsWith("file://") ? new URL(filename).pathname : filename;
	const local = relative(ROOT, resolve(path)).replaceAll("\\", "/");
	return local.startsWith("..") ? filename : local;
}

const missing = [...expected].filter((key) => !actual.has(key)).sort();
const extra = [...actual].filter((key) => !expected.has(key)).sort();
console.log(`expected ${expected.size} file|rule pairs, found ${actual.size}`);
for (const key of missing) console.log(`missing: ${key}`);
for (const key of extra) console.log(`extra:   ${key}`);
if (missing.length > 0 || extra.length > 0) process.exitCode = 1;
