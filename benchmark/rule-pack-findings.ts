import { resolve } from "node:path";
import { CANONICAL_RULE_IDS } from "./rule-ids.ts";

const ROOT = resolve(import.meta.dir, "..");

export const RULE_IDS = Object.values(CANONICAL_RULE_IDS).sort((a, b) => a.localeCompare(b));

export interface Diagnostic {
	readonly code: string;
	readonly filename: string;
}

export type FindingsRunner = (rels: readonly string[]) => Promise<readonly Diagnostic[]>;

async function defaultRunner(rels: readonly string[]): Promise<readonly Diagnostic[]> {
	const run = Bun.spawnSync(
		["bunx", "oxlint", "-c", "lint/.oxlintrc.json", "--format", "json", ...rels],
		{ cwd: ROOT, stdout: "pipe", stderr: "pipe" },
	);

	if (run.exitCode !== 0 && run.exitCode !== 1) {
		throw new Error(new TextDecoder().decode(run.stderr));
	}

	const report = JSON.parse(new TextDecoder().decode(run.stdout)) as {
		diagnostics: Diagnostic[];
	};

	return report.diagnostics;
}

export async function readRulePackFindings(
	rels: readonly string[],
	runner: FindingsRunner = defaultRunner,
) {
	const diagnostics = await runner(rels);
	const pairs = new Set<string>();
	const byFile = new Map<string, Set<string>>();
	const byRule = new Map<string, number>();

	for (const diagnostic of diagnostics) {
		const rule = CANONICAL_RULE_IDS[diagnostic.code];

		if (rule === undefined) throw new Error(`unexpected rule id ${diagnostic.code}`);

		const key = `${diagnostic.filename}|${rule}`;

		if (pairs.has(key)) continue;

		pairs.add(key);

		const rules = byFile.get(diagnostic.filename) ?? new Set<string>();

		rules.add(rule);

		byFile.set(diagnostic.filename, rules);

		byRule.set(rule, (byRule.get(rule) ?? 0) + 1);
	}

	for (const rel of rels) {
		if (!byFile.has(rel)) byFile.set(rel, new Set<string>());
	}

	return {
		pairs(): ReadonlySet<string> {
			return pairs;
		},
		rulesFor(file: string): readonly string[] {
			return [...(byFile.get(file) ?? [])].sort();
		},
		has(file: string): boolean {
			return byFile.has(file);
		},
		count(): number {
			return pairs.size;
		},
		countFor(rule: string): number {
			return byRule.get(rule) ?? 0;
		},
	};
}
