/** Deterministic generator for the rule-pack admission corpus. */
import { mkdir, readdir } from "node:fs/promises";
import path from "node:path";
import { CANONICAL_RULE_IDS } from "./rule-ids.ts";
import { mapTemplates, templateCount } from "./corpus-templates.ts";
const ROOT = path.resolve(import.meta.dir, "..");
const CORPUS = path.join(ROOT, "benchmark", "corpus");
const FILES_FROM = path.join(CORPUS, "files.txt");
const MANIFEST = path.join(CORPUS, "manifest.json");
const REPLICATIONS = 25;
const TARGET_LOC = 150;
const GENERATED_NAME = /^(unit-\d+\.test\.ts|unit-\d+\.ts|files\.txt|manifest\.json)$/;

const RULE_IDS = [
	"arktype-schema-strings",
	"no-expect-typeof-tobe",
	"no-non-null-assertion",
	"no-raw-locator-in-spec",
	"no-raw-response-in-elysia",
	"no-static-classes",
	"no-toBeInstanceOf",
	"no-unknown-as-cast",
	"no-waitForTimeout",
	"prefer-bun-file-io",
	"template-literals-only",
	"type-predicate-name",
].sort((a, b) => a.localeCompare(b));

function render(id: string, body: (tag: string) => string[], tag: string): string {
	const lines = [`// rule-validator benchmark corpus unit ${tag} (${id})`, ...body(tag)];
	for (let n = 1; lines.length < TARGET_LOC; n++) {
		lines.push(`// corpus unit ${tag} ${id} padding ${n} deterministic filler`);
	}
	return `${lines.join("\n")}\n`;
}

function padLabel(value: number): string {
	return String(value).padStart(3, "0");
}

function isTestFile(index: number): boolean {
	return index % 7 === 0;
}

interface GeneratedFile {
	readonly rel: string;
	readonly content: string;
}

function buildFiles(): GeneratedFile[] {
	const templates = mapTemplates((id, body) => ({ id, body }));
	const files: GeneratedFile[] = [];
	for (let index = 1; index <= REPLICATIONS * templateCount(); index++) {
		const tag = padLabel(index);
		const template = templates[(index - 1) % templates.length];
		if (template === undefined) throw new Error("template lookup failed");
		const name = `unit-${tag}${isTestFile(index) ? ".test.ts" : ".ts"}`;
		files.push({
			rel: `benchmark/corpus/${name}`,
			content: render(template.id, template.body, tag),
		});
	}
	return files;
}

function countLoc(content: string): number {
	return content.endsWith("\n") ? content.split("\n").length - 1 : content.split("\n").length;
}

async function rulePackFindings(rels: readonly string[]): Promise<{
	byFile: Map<string, Set<string>>;
	byRule: Map<string, number>;
	total: number;
}> {
	const run = Bun.spawnSync(
		["bunx", "oxlint", "-c", "lint/.oxlintrc.json", "--format", "json", ...rels],
		{ cwd: ROOT, stdout: "pipe", stderr: "pipe" },
	);
	if (run.exitCode !== 0 && run.exitCode !== 1) {
		throw new Error(new TextDecoder().decode(run.stderr));
	}
	const parsed = JSON.parse(new TextDecoder().decode(run.stdout)) as {
		diagnostics: Array<{ code: string; filename: string }>;
	};
	const byFile = new Map<string, Set<string>>();
	const byRule = new Map<string, number>();
	const seen = new Set<string>();
	for (const diagnostic of parsed.diagnostics) {
		const rule = CANONICAL_RULE_IDS[diagnostic.code];
		if (rule === undefined) throw new Error(`unexpected rule id ${diagnostic.code}`);
		const key = `${diagnostic.filename}\u0000${rule}`;
		if (seen.has(key)) continue;
		seen.add(key);
		const rules = byFile.get(diagnostic.filename) ?? new Set<string>();
		rules.add(rule);
		byFile.set(diagnostic.filename, rules);
		byRule.set(rule, (byRule.get(rule) ?? 0) + 1);
	}
	for (const rel of rels) {
		if (!byFile.has(rel)) byFile.set(rel, new Set<string>());
	}
	return { byFile, byRule, total: seen.size };
}

async function main(): Promise<void> {
	await mkdir(CORPUS, { recursive: true });
	for (const entry of await readdir(CORPUS)) {
		if (GENERATED_NAME.test(entry)) await Bun.file(path.join(CORPUS, entry)).delete();
	}

	const files = buildFiles();
	await Promise.all(files.map((file) => Bun.write(path.join(ROOT, file.rel), file.content)));
	const rels = files.map((file) => file.rel).sort();
	await Bun.write(FILES_FROM, `${rels.join("\n")}\n`);

	const { byFile, byRule, total } = await rulePackFindings(rels);
	const manifest: { files: Record<string, { rules: string[] }> } = {
		files: Object.fromEntries(
			rels.map((rel) => {
				const rules = [...(byFile.get(rel) ?? [])].sort();
				return [rel, { rules }];
			}),
		),
	};
	await Bun.write(MANIFEST, `${JSON.stringify(manifest, null, 2)}\n`);

	const totalLoc = files.reduce((sum, file) => sum + countLoc(file.content), 0);
	console.log(`files: ${files.length}`);
	console.log(`LoC: ${totalLoc}`);
	console.log(`expected rules per file: ${total}`);
	console.log("by rule:");
	for (const rule of RULE_IDS) console.log(`  ${rule}: ${byRule.get(rule) ?? 0}`);
}

await main();
