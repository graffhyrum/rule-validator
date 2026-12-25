import { resolve } from "node:path";
import { readRulePackFindings } from "./support/rule-pack-findings.ts";

const ROOT = resolve(import.meta.dir, "..");

const rels = (await Bun.file(resolve(ROOT, "benchmark/corpus/files.txt")).text())
	.split(/\r?\n/)
	.filter((line) => line.length > 0);

const manifest = JSON.parse(
	await Bun.file(resolve(ROOT, "benchmark/corpus/manifest.json")).text(),
) as { files: Record<string, { rules: string[] }> };

const expected = new Set<string>();

for (const [file, entry] of Object.entries(manifest.files)) {
	for (const rule of entry.rules) expected.add(`${file}|${rule}`);
}

const findings = await readRulePackFindings(rels);

const actual = findings.pairs();

const missing = [...expected].filter((key) => !actual.has(key)).sort((a, b) => a.localeCompare(b));
const extra = [...actual].filter((key) => !expected.has(key)).sort((a, b) => a.localeCompare(b));

console.log(`expected ${expected.size} file|rule pairs, found ${actual.size}`);

for (const key of missing) console.log(`missing: ${key}`);

for (const key of extra) console.log(`extra:   ${key}`);

if (missing.length > 0 || extra.length > 0) process.exitCode = 1;
