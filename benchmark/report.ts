/** Render a compact Markdown report from benchmark/results/*.json. */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

const RESULTS = resolve(import.meta.dir, "results");
const read = (name: string): string => readFileSync(resolve(RESULTS, name), "utf8");
const json = (name: string): Record<string, unknown> =>
	JSON.parse(read(name)) as Record<string, unknown>;

const timing = json("timing.json");
const runs = (timing.results ?? []) as Array<Record<string, unknown>>;
const memory = json("memory.json");
const parity = json("parity.json");
const counts = (parity.counts ?? {}) as Record<string, number>;

function toolName(command: string): string {
	const found = command.match(/run-([a-z-]+)\.sh/);
	return found?.[1] ?? command;
}

function ms(value: unknown): string {
	return typeof value === "number" ? (value * 1000).toFixed(1) : "-";
}

function kb(value: unknown): string {
	return typeof value === "number" ? Math.round(value).toLocaleString() : "-";
}

console.log("| command | median ms | min ms | max ms | median peak RSS (KB) |");
console.log("| --- | ---: | ---: | ---: | ---: |");
for (const run of runs) {
	const name = toolName(String(run.command ?? ""));
	const mem = (memory[name] ?? {}) as Record<string, unknown>;
	console.log(
		`| ${name} | ${ms(run.median)} | ${ms(run.min)} | ${ms(run.max)} | ${kb(mem.median_kb)} |`,
	);
}

console.log("");
console.log("## Findings parity");
console.log(`- baseline: ${counts.baseline ?? "-"}`);
console.log(`- oxlint: ${counts.oxlint ?? "-"}`);
console.log(`- expected: ${counts.expected ?? "-"}`);
const baselineVsExpected = (parity.baselineVsExpected ?? {}) as Record<string, unknown[]>;
const oxlintVsExpected = (parity.oxlintVsExpected ?? {}) as Record<string, unknown[]>;
const core = (parity.parity ?? {}) as Record<string, unknown[]>;
console.log(
	`- baseline vs expected: ${baselineVsExpected.missing?.length ?? "-"} missing, ${baselineVsExpected.extra?.length ?? "-"} extra`,
);
console.log(
	`- oxlint vs expected: ${oxlintVsExpected.missing?.length ?? "-"} missing, ${oxlintVsExpected.extra?.length ?? "-"} extra`,
);
console.log(
	`- baseline vs oxlint: ${core.baselineOnly?.length ?? "-"} baseline-only, ${core.oxlintOnly?.length ?? "-"} oxlint-only, ${core.severityMismatch?.length ?? "-"} severity mismatches`,
);

console.log("");
console.log("## LoC");
for (const line of read("loc.txt").trim().split(/\r?\n/)) console.log(`- ${line}`);
