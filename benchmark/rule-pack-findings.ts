import { resolve } from "node:path";
import { CANONICAL_RULE_IDS } from "./rule-ids.ts";

const ROOT = resolve(import.meta.dir, "..");

export const RULE_IDS = Object.values(CANONICAL_RULE_IDS).sort((a, b) => a.localeCompare(b));

export interface Diagnostic {
	readonly code: string;
	readonly filename: string;
}

export type FindingsRunner = (rels: readonly string[]) => Promise<readonly Diagnostic[]>;

function defaultRunner(rels: readonly string[]) {
	const run = Bun.spawnSync(
		["bunx", "oxlint", "-c", "lint/.oxlintrc.json", "--format", "json", ...rels],
		{ cwd: ROOT, stdout: "pipe", stderr: "pipe" },
	);

	if (run.exitCode !== 0 && run.exitCode !== 1) {
		throw new Error(new TextDecoder().decode(run.stderr));
	}

	let report: { diagnostics: Diagnostic[] };

	try {
		report = JSON.parse(new TextDecoder().decode(run.stdout)) as { diagnostics: Diagnostic[] };
	} catch (error) {
		const stderr = new TextDecoder().decode(run.stderr);

		throw new Error(`oxlint output was not valid JSON: ${stderr}`, { cause: error });
	}

	return Promise.resolve(report.diagnostics);
}

function relativePath(filename: string) {
	const path = filename.startsWith("file://") ? new URL(filename).pathname : filename;
	const prefix = `${ROOT}/`;

	return path.startsWith(prefix) ? path.slice(prefix.length) : path;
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

		if (rule === undefined) {
			if (diagnostic.code.startsWith("eslint(")) continue;

			throw new Error(`unexpected rule id ${diagnostic.code}`);
		}

		const rel = relativePath(diagnostic.filename);
		const key = `${rel}|${rule}`;

		if (pairs.has(key)) continue;

		pairs.add(key);

		const rules = byFile.get(rel) ?? new Set<string>();

		rules.add(rule);

		byFile.set(rel, rules);

		byRule.set(rule, (byRule.get(rule) ?? 0) + 1);
	}

	for (const rel of rels) {
		if (!byFile.has(rel)) byFile.set(rel, new Set<string>());
	}

	return {
		pairs() {
			return pairs;
		},
		rulesFor(file: string) {
			return [...(byFile.get(file) ?? [])].sort((a, b) => a.localeCompare(b));
		},
		has(file: string) {
			return byFile.has(file);
		},
		count() {
			return pairs.size;
		},
		countFor(rule: string) {
			return byRule.get(rule) ?? 0;
		},
	};
}
