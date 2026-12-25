import { mkdir, readdir } from "node:fs/promises";
import path from "node:path";
import { mapTemplates, templateCount } from "./corpus-templates.ts";
import { RULE_IDS, readRulePackFindings } from "./support/rule-pack-findings.ts";

const ROOT = path.resolve(import.meta.dir, "..");
const CORPUS = path.join(ROOT, "benchmark", "corpus");
const FILES_FROM = path.join(CORPUS, "files.txt");
const MANIFEST = path.join(CORPUS, "manifest.json");
const REPLICATIONS = 25;
const TARGET_LOC = 150;
const GENERATED_NAME = /^(unit-\d+\.test\.ts|unit-\d+\.ts|files\.txt|manifest\.json)$/;

function render(id: string, body: (tag: string) => string[], tag: string) {
	const lines = [`// rule-validator benchmark corpus unit ${tag} (${id})`, ...body(tag)];

	for (let n = 1; lines.length < TARGET_LOC; n++) {
		lines.push(`// corpus unit ${tag} ${id} padding ${n} deterministic filler`);
	}

	return `${lines.join("\n")}\n`;
}

function padLabel(value: number) {
	return String(value).padStart(3, "0");
}

function isTestFile(index: number) {
	return index % 7 === 0;
}

interface GeneratedFile {
	readonly rel: string;
	readonly content: string;
}

function buildFiles() {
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

function countLoc(content: string) {
	return content.endsWith("\n") ? content.split("\n").length - 1 : content.split("\n").length;
}

async function main() {
	await mkdir(CORPUS, { recursive: true });

	for (const entry of await readdir(CORPUS)) {
		if (GENERATED_NAME.test(entry)) await Bun.file(path.join(CORPUS, entry)).delete();
	}

	const files = buildFiles();

	await Promise.all(files.map((file) => Bun.write(path.join(ROOT, file.rel), file.content)));

	const rels = files.map((file) => file.rel).sort();

	await Bun.write(FILES_FROM, `${rels.join("\n")}\n`);

	const findings = await readRulePackFindings(rels);

	const manifest: { files: Record<string, { rules: string[] }> } = {
		files: Object.fromEntries(rels.map((rel) => [rel, { rules: [...findings.rulesFor(rel)] }])),
	};

	await Bun.write(MANIFEST, `${JSON.stringify(manifest, null, 2)}\n`);

	const totalLoc = files.reduce((sum, file) => sum + countLoc(file.content), 0);

	console.log(`files: ${files.length}`);

	console.log(`LoC: ${totalLoc}`);

	console.log(`expected rules per file: ${findings.count()}`);

	console.log("by rule:");

	for (const rule of RULE_IDS) console.log(`  ${rule}: ${findings.countFor(rule)}`);
}

await main();
