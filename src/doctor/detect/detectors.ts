// Detectors: pure readers that return findings. Never call mutate(), never write.
// Gate chain order is enforced by the orchestrator via ctx.configState.
import path from "node:path";
import { glob } from "glob";
import { AST_RULES } from "../../rules/registry/all-rules.js";
import { RULES } from "../../support/rules/rules.ts";
import type { DetectorContext, DetectorDescriptor, DoctorFinding } from "../core/types.ts";
import { readASTRule } from "../../rules/registry/rule.ts";

import { readInvalidConfig, readMalformedConfig } from "../core/types.ts";
import { readRule } from "../../scan/text/violation-view.ts";
import { readConfigStateU0, readConfigStateU1, readDetectorContext } from "../core/types-view.ts";
import {
	finding,
	gitignoreHasDoctorEntry,
	levenshtein,
	restDetectors,
	truncate,
} from "./detect-rest.ts";
export const DETECTORS: readonly DetectorDescriptor[] = [
	...restDetectors(),
	{
		id: "fm-configs-config-file-malformed-json",
		description: "rule-validator.config.json exists but is not valid JSON",
		quick: true,
		detect: detectConfigMalformed,
	},
	{
		id: "fm-configs-config-schema-reject",
		description: "Config JSON rejected by the arktype schema",
		quick: true,
		detect: detectConfigSchema,
	},
	{
		id: "fm-configs-config-unknown-rule-name",
		description: "Config `rules` keys match no registered rule (silent no-op)",
		quick: false,
		detect: detectUnknownRuleNames,
	},
	{
		id: "fm-configs-config-exclude-glob-no-match",
		description: "Top-level exclude glob matches zero files",
		quick: false,
		detect: detectExcludeGlobNoMatch,
	},
	{
		id: "fm-io-gitignore-missing-doctor-dir",
		description: "Repo does not ignore .doctor/ (run artifacts could be committed)",
		quick: true,
		detect: detectGitignoreMissingDoctor,
	},
];
async function detectGitignoreMissingDoctor(ctx: DetectorContext): Promise<DoctorFinding[]> {
	const repoRoot = readDetectorContext(ctx)[1];
	if (!repoRoot) return [];
	const gitignorePath = path.join(repoRoot, ".gitignore");
	if (await gitignoreHasDoctorEntry(gitignorePath)) return [];
	return [
		finding(
			"fm-io-gitignore-missing-doctor-dir",
			"warning",
			"Repo does not ignore .doctor/ — doctor run artifacts (with pre-edit file backups) could be committed",
			{
				path: gitignorePath,
				repo_root: repoRoot,
			},
			{
				autoFixable: true,
				command: "rule-validator doctor --fix --only fm-io-gitignore-missing-doctor-dir",
				hint: "Appends `.doctor/` to .gitignore (verbatim backup kept; undo restores byte-identically).",
			},
		),
	];
}
async function detectExcludeGlobNoMatch(ctx: DetectorContext): Promise<DoctorFinding[]> {
	if (readConfigStateU0(readDetectorContext(ctx)[3])[0] !== "ok") return [];
	const misses = await unmatchedExcludes(
		readConfigStateU1(readDetectorContext(ctx)[3])[0].exclude ?? [],
		readDetectorContext(ctx)[0],
	);
	if (misses.length === 0) return [];
	return [
		finding(
			"fm-configs-config-exclude-glob-no-match",
			"info",
			"Exclude glob(s) match zero files under the cwd — the exclusion is inert or the cwd differs",
			{
				path: readConfigStateU1(readDetectorContext(ctx)[3])[1],
				patterns_with_zero_matches: misses.join(", "),
			},
			{
				autoFixable: false,
				hint: "Check the glob spelling. Intentional in CI or monorepo configs — verify, don't delete.",
			},
		),
	];
}
async function unmatchedExcludes(patterns: readonly string[], cwd: string): Promise<string[]> {
	const misses: string[] = [];
	for (const pattern of patterns) {
		if (/[$]/.test(pattern)) continue;
		if (await globMatchesNothing(pattern, cwd)) misses.push(pattern);
	}
	return misses;
}
async function globMatchesNothing(pattern: string, cwd: string): Promise<boolean> {
	const matches = await glob(pattern, { cwd, nodir: true }).catch(() => [] as string[]);
	return matches.length === 0;
}
async function detectUnknownRuleNames(ctx: DetectorContext): Promise<DoctorFinding[]> {
	if (readConfigStateU0(readDetectorContext(ctx)[3])[0] !== "ok") return [];
	const keys = Object.keys(readConfigStateU1(readDetectorContext(ctx)[3])[0].rules ?? {});
	if (keys.length === 0) return [];
	const known = new Map<string, string>();
	for (const rule of RULES) known.set(readRule(rule)[0].toLowerCase(), readRule(rule)[0]);
	for (const rule of AST_RULES) known.set(readASTRule(rule)[0].toLowerCase(), readASTRule(rule)[0]);
	const unknown = keys.filter(
		(key) =>
			!RULES.some((r) => readRule(r)[0] === key) &&
			!AST_RULES.some((r) => readASTRule(r)[0] === key),
	);
	if (unknown.length === 0) return [];
	const suggestions = unknown.map(
		(key) => `${key} → did you mean ${closestKnown(key, known) ?? "(no close match)"}?`,
	);
	return [
		finding(
			"fm-configs-config-unknown-rule-name",
			"warning",
			`Config rules section names ${unknown.length} unknown rule(s) — those exclusions are inert`,
			{
				path: readConfigStateU1(readDetectorContext(ctx)[3])[1],
				unknown_rules: unknown.join(", "),
				suggestions: suggestions.join(" | "),
			},
			{
				autoFixable: false,
				hint: "Edit the config by hand. doctor never strips keys — your config may target a newer binary with more rules.",
			},
		),
	];
}
function closestKnown(key: string, known: Map<string, string>): string | null {
	let best: {
		name: string;
		distance: number;
	} | null = null;
	for (const [lowered, name] of known) {
		const distance = levenshtein(key.toLowerCase(), lowered);
		if (distance <= 3 && (!best || distance < best.distance)) best = { name, distance };
	}
	return best?.name ?? null;
}
async function detectConfigSchema(ctx: DetectorContext): Promise<DoctorFinding[]> {
	const invalid = readInvalidConfig(readDetectorContext(ctx)[3]);
	if (!invalid) return [];
	const configPath = invalid[0];
	const summary = invalid[1];
	return [
		finding(
			"fm-configs-config-schema-reject",
			"error",
			"rule-validator.config.json failed schema validation",
			{
				path: configPath,
				arkype_summary: truncate(summary, 300),
			},
			{
				autoFixable: false,
				hint: "Fix the offending key named in the summary (common causes: unknown top-level key, `exclude` not a string array, root is an array).",
			},
		),
	];
}
async function detectConfigMalformed(ctx: DetectorContext): Promise<DoctorFinding[]> {
	const malformed = readMalformedConfig(readDetectorContext(ctx)[3]);
	if (!malformed) return [];
	const configPath = malformed[0];
	const error = malformed[1];
	return [
		finding(
			"fm-configs-config-file-malformed-json",
			"error",
			"rule-validator.config.json is not valid JSON",
			{
				path: configPath,
				parse_error: error,
			},
			{
				autoFixable: false,
				hint: "Fix the JSON syntax by hand. doctor does not rewrite your config.",
			},
		),
	];
}
