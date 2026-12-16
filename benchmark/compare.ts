/** Compare rule-validator findings against oxlint findings on the generated corpus. */
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { relative, resolve } from "node:path";

const ROOT = resolve(import.meta.dir, "..");
const CORPUS = resolve(ROOT, "benchmark/corpus");
const OX_CONFIG = "lint/.oxlintrc.json";
const RESULTS = resolve(ROOT, "benchmark/results");

const RV_TO_CANON: Record<string, string> = {
	"typescript(no-non-null-assertion)": "no-non-null-assertion",
	"rv(no-wait-for-timeout)": "no-waitForTimeout",
	"rv(template-literals-only)": "template-literals-only",
	"rv(no-static-classes)": "no-static-classes",
	"rv(no-expect-typeof-tobe)": "no-expect-typeof-tobe",
	"rv(no-to-be-instance-of)": "no-toBeInstanceOf",
	"rv(no-unknown-as-cast)": "no-unknown-as-cast",
	"rv(no-raw-response-in-elysia)": "no-raw-response-in-elysia",
	"rv(no-raw-locator-in-spec)": "no-raw-locator-in-spec",
	"rv(arktype-schema-strings)": "arktype-schema-strings",
	"rv(type-predicate-name)": "type-predicate-name",
	"rv(prefer-bun-file-io)": "prefer-bun-file-io",
};

type Finding = { file: string; line: number; rule: string; severity: string };
type ByKey = Map<string, Finding>;

function spawnJson(cmd: string[], cwd: string, label: string): unknown {
	const result = Bun.spawnSync(cmd, { cwd, stdout: "pipe", stderr: "pipe" });
	if (result.exitCode !== 0 && result.exitCode !== 1) {
		const err = new TextDecoder().decode(result.stderr);
		throw new Error(`${label} exited ${result.exitCode}: ${err}`);
	}
	const text = new TextDecoder().decode(result.stdout).trim();
	return JSON.parse(text) as unknown;
}

function normalizeFile(raw: string): string {
	const posix = raw.replace(/\\/g, "/");
	if (posix.startsWith("../corpus/")) {
		return `benchmark/corpus/${posix.slice("../corpus/".length)}`;
	}
	if (posix.startsWith("/")) {
		return relative(ROOT, posix).replace(/\\/g, "/");
	}
	return posix;
}

function keyOf(f: Finding): string {
	return `${f.file}:${f.line}:${f.rule}`;
}

function asRecord(value: unknown, label: string): Record<string, unknown> {
	if (typeof value !== "object" || value === null) throw new Error(`${label}: not an object`);
	return value as Record<string, unknown>;
}

function asArray(value: unknown, label: string): unknown[] {
	if (!Array.isArray(value)) throw new Error(`${label}: not an array`);
	return value;
}

function baselineFindings(): ByKey {
	const data = asRecord(
		spawnJson(
			["bun", "run", "src/cli/cli.ts", "--json", "--files-from", "benchmark/corpus/files.txt"],
			ROOT,
			"rule-validator",
		),
		"rule-validator output",
	);
	const out: ByKey = new Map();
	for (const raw of asArray(data.violations, "rule-validator violations")) {
		const v = asRecord(raw, "violation");
		const f: Finding = {
			file: normalizeFile(String(v.file)),
			line: Number(v.line),
			rule: String(v.rule),
			severity: String(v.severity) === "warning" ? "warning" : "error",
		};
		out.set(keyOf(f), f);
	}
	return out;
}

function oxlintFindings(): ByKey {
	const files = readFileSync(resolve(CORPUS, "files.txt"), "utf8")
		.split(/\r?\n/)
		.filter((line) => line.length > 0);
	const data = asRecord(
		spawnJson(
			[
				"bun",
				"lint",
				"--no-script",
				"--type-aware",
				"--config",
				OX_CONFIG,
				"--format",
				"json",
				...files,
			],
			ROOT,
			"bun lint",
		),
		"oxlint output",
	);
	const out: ByKey = new Map();
	for (const raw of asArray(data.diagnostics, "oxlint diagnostics")) {
		const d = asRecord(raw, "diagnostic");
		const code = String(d.code);
		const rule = RV_TO_CANON[code] ?? code;
		const label = asArray(d.labels, "diagnostic labels")[0];
		const span = label === undefined ? undefined : asRecord(asRecord(label, "label").span, "span");
		const f: Finding = {
			file: normalizeFile(String(d.filename)),
			line: Number(span?.line ?? 0),
			rule,
			severity: String(d.severity) === "warning" ? "warning" : "error",
		};
		out.set(keyOf(f), f);
	}
	return out;
}

function expectedPresence(): Set<string> {
	const manifest = asRecord(
		JSON.parse(readFileSync(resolve(CORPUS, "manifest.json"), "utf8")) as unknown,
		"manifest",
	);
	const files = asRecord(manifest.files, "manifest.files");
	const out = new Set<string>();
	for (const [file, raw] of Object.entries(files)) {
		const rules = asArray(asRecord(raw, "manifest entry").rules, "manifest rules");
		for (const rule of rules) out.add(`${normalizeFile(file)}|${String(rule)}`);
	}
	return out;
}

function presence(map: ByKey): Set<string> {
	const out = new Set<string>();
	for (const f of map.values()) out.add(`${f.file}|${f.rule}`);
	return out;
}

function diffSets(
	actual: Set<string>,
	expected: Set<string>,
): { missing: string[]; extra: string[] } {
	return {
		missing: [...expected].filter((x) => !actual.has(x)).sort(),
		extra: [...actual].filter((x) => !expected.has(x)).sort(),
	};
}

function summarize(label: string, map: ByKey): void {
	const byRule = new Map<string, number>();
	for (const f of map.values()) byRule.set(f.rule, (byRule.get(f.rule) ?? 0) + 1);
	console.log(`${label}: ${map.size} findings`);
	for (const [rule, count] of [...byRule.entries()].sort()) console.log(`  ${rule}: ${count}`);
}

const baseline = baselineFindings();
const oxlint = oxlintFindings();
const expected = expectedPresence();
const baselineVsExpected = diffSets(presence(baseline), expected);
const oxlintVsExpected = diffSets(presence(oxlint), expected);
const baselineKeys = new Set(baseline.keys());
const oxlintKeys = new Set(oxlint.keys());
const parity = {
	baselineOnly: [...baselineKeys].filter((k) => !oxlintKeys.has(k)).sort(),
	oxlintOnly: [...oxlintKeys].filter((k) => !baselineKeys.has(k)).sort(),
	severityMismatch: [...baselineKeys]
		.filter((key) => {
			const fromBaseline = baseline.get(key);
			const fromOxlint = oxlint.get(key);
			return (
				fromBaseline !== undefined &&
				fromOxlint !== undefined &&
				fromBaseline.severity !== fromOxlint.severity
			);
		})
		.sort(),
};

summarize("rule-validator", baseline);
summarize("oxlint", oxlint);
console.log(`expected (file|rule presence): ${expected.size}`);
console.log(
	`baseline vs expected: missing=${baselineVsExpected.missing.length} extra=${baselineVsExpected.extra.length}`,
);
console.log(
	`oxlint vs expected: missing=${oxlintVsExpected.missing.length} extra=${oxlintVsExpected.extra.length}`,
);
console.log(
	`baseline vs oxlint (file:line:rule): baselineOnly=${parity.baselineOnly.length} oxlintOnly=${parity.oxlintOnly.length} severityMismatch=${parity.severityMismatch.length}`,
);

for (const [label, d] of [
	["baseline", baselineVsExpected],
	["oxlint", oxlintVsExpected],
] as const) {
	for (const x of d.missing.slice(0, 15)) console.log(`  ${label} missing: ${x}`);
	for (const x of d.extra.slice(0, 15)) console.log(`  ${label} extra:   ${x}`);
}
for (const x of parity.baselineOnly.slice(0, 15)) console.log(`  baselineOnly: ${x}`);
for (const x of parity.oxlintOnly.slice(0, 15)) console.log(`  oxlintOnly:   ${x}`);
for (const x of parity.severityMismatch.slice(0, 15)) console.log(`  severityMismatch: ${x}`);

mkdirSync(RESULTS, { recursive: true });
writeFileSync(
	resolve(RESULTS, "parity.json"),
	`${JSON.stringify(
		{
			counts: { baseline: baseline.size, oxlint: oxlint.size, expected: expected.size },
			baselineVsExpected,
			oxlintVsExpected,
			parity,
		},
		null,
		2,
	)}\n`,
);
console.log(`wrote ${relative(ROOT, resolve(RESULTS, "parity.json"))}`);

const aligned =
	baselineVsExpected.missing.length === 0 &&
	baselineVsExpected.extra.length === 0 &&
	oxlintVsExpected.missing.length === 0 &&
	oxlintVsExpected.extra.length === 0 &&
	parity.baselineOnly.length === 0 &&
	parity.oxlintOnly.length === 0 &&
	parity.severityMismatch.length === 0;
if (!aligned && !process.argv.includes("--no-fail")) process.exitCode = 1;
