import { promises as fs } from "node:fs";
import * as ts from "typescript";
import { AST_RULES } from "../../rules/registry/all-rules.js";
import { SMOKE_SOURCE } from "../../rules/schema/doctor-smoke.ts";
import type { ASTRule } from "../../rules/registry/rule.js";
import { runRules, readFoundViolation, readRuleResult } from "../../rules/run/runner.ts";
import { readASTRule } from "../../rules/registry/rule.ts";
import { RULES } from "../../support/rules/rules.ts";
import type { Rule } from "../../scan/text/index.ts";
import { createAnalyzer } from "../../typescript/compiler.ts";
import type { DetectorContext, DetectorDescriptor, DoctorFinding } from "../core/types.ts";
import { readRule } from "../../scan/text/violation-view.ts";
import { readDetectorContext } from "../core/types-view.ts";

const SMOKE_EXPECTED = ["no-unknown-as-cast", "no-waitForTimeout"] as const;
export function restDetectors(): readonly DetectorDescriptor[] {
	return [
		{
			id: "fm-io-doctor-dir-unwritable",
			description: ".doctor/ artifacts cannot be persisted — fixes refuse",
			quick: true,
			detect: detectDoctorDirUnwritable,
		},
		{
			id: "fm-runtime-not-bun",
			description: "CLI is not running under Bun",
			quick: true,
			detect: detectNotBun,
		},
		{
			id: "fm-rules-engine-regex-missing-g-flag",
			description: "A registered regex rule lacks the g flag (matchAll would crash)",
			quick: true,
			detect: detectRegexMissingGFlag,
		},
		{
			id: "fm-rules-engine-registry-integrity",
			description:
				"Registry invariants: unique names, valid severities, non-empty messages/visitors",
			quick: true,
			detect: detectRegistryIntegrity,
		},
		{
			id: "fm-rules-engine-ast-smoke-fails",
			description: "AST engine produces zero violations on a known-bad snippet",
			quick: false,
			detect: detectAstSmokeFails,
		},
		{
			id: "fm-rules-engine-parse-diagnostics",
			description: "TypeScript parseDiagnostics canary (AST under-report risk)",
			quick: false,
			detect: detectParseDiagnostics,
		},
	];
}
async function detectParseDiagnostics(): Promise<DoctorFinding[]> {
	const probe = ts.createSourceFile(
		"doctor-probe.ts",
		"const x: = ;",
		ts.ScriptTarget.Latest,
		true,
	);
	const diagnostics = (
		probe as ts.SourceFile & {
			parseDiagnostics?: unknown;
		}
	).parseDiagnostics;
	if (Array.isArray(diagnostics) && diagnostics.length > 0) return [];
	return [
		finding(
			"fm-rules-engine-parse-diagnostics",
			"warning",
			"TypeScript parse diagnostics are not visible to this install — AST under-reporting is undetectable",
			{
				ts_version: ts.version,
				parseDiagnostics:
					diagnostics === undefined ? "undefined (API moved?)" : String(diagnostics),
			},
			{ autoFixable: false, hint: "Check the typescript package mapping in package.json." },
		),
	];
}
async function detectAstSmokeFails(): Promise<DoctorFinding[]> {
	try {
		return smokeFindings(await runEngineSmoke());
	} catch (error) {
		return [smokeThrew(error)];
	}
}
export function smokeFindings(result: {
	readonly fired: readonly string[];
	readonly total: number;
}): DoctorFinding[] {
	if (result.total > 0 && SMOKE_EXPECTED.some((name) => result.fired.includes(name))) return [];
	return [smokeMissed(result)];
}
export function smokeMissed(result: {
	readonly fired: readonly string[];
	readonly total: number;
}): DoctorFinding {
	const message =
		result.total === 0
			? "AST engine fired zero violations on known-bad input — the linter may be silently dead"
			: "AST engine ran but the expected smoke rules did not fire";
	return finding(
		"fm-rules-engine-ast-smoke-fails",
		"error",
		message,
		{
			ts_version: ts.version,
			smoke_violations: String(result.total),
			fired: result.fired.join(",") || "(none)",
		},
		{
			autoFixable: false,
			hint: "Reinstall the toolchain: bun install --frozen-lockfile. If it persists, report with the output of `bun --version` and `ts.version`.",
		},
	);
}
export function smokeThrew(error: unknown): DoctorFinding {
	return finding(
		"fm-rules-engine-ast-smoke-fails",
		"error",
		"AST engine threw during an in-memory smoke test",
		{
			ts_version: ts.version,
			error: error instanceof Error ? error.message : String(error),
		},
		{ autoFixable: false, hint: "Reinstall dependencies: bun install --frozen-lockfile." },
	);
}
async function detectRegistryIntegrity(): Promise<DoctorFinding[]> {
	const issues = [...regexRegistryIssues(RULES), ...astRegistryIssues(AST_RULES)];
	if (issues.length === 0) return [];
	return [
		finding(
			"fm-rules-engine-registry-integrity",
			"error",
			"Rule registry invariant(s) violated",
			{
				issues: issues.join("; "),
			},
			{ autoFixable: false },
		),
	];
}
export function astRegistryIssues(rules: readonly ASTRule[]): string[] {
	return [
		...duplicateNameIssues(
			rules.map((r) => readASTRule(r)[0]),
			"ast",
		),
		...rules.flatMap((r) =>
			readASTRule(r)[1].trim() ? [] : [`ast rule ${readASTRule(r)[0]}: empty description`],
		),
		...rules.flatMap((r) =>
			typeof readASTRule(r)[3] === "function"
				? []
				: [`ast rule ${readASTRule(r)[0]}: visit is not a function`],
		),
		...rules.flatMap((r) =>
			readASTRule(r)[2] === "error" || readASTRule(r)[2] === "warning"
				? []
				: [`ast rule ${readASTRule(r)[0]}: invalid severity`],
		),
	];
}
export function regexRegistryIssues(rules: readonly Rule[]): string[] {
	return [
		...duplicateNameIssues(
			rules.map((r) => readRule(r)[0]),
			"regex",
		),
		...rules.flatMap((r) =>
			readRule(r)[2].trim() ? [] : [`regex rule ${readRule(r)[0]}: empty message`],
		),
		...rules.flatMap((r) =>
			readRule(r)[3] === "error" || readRule(r)[3] === "warning"
				? []
				: [`regex rule ${readRule(r)[0]}: invalid severity`],
		),
	];
}
async function detectRegexMissingGFlag(): Promise<DoctorFinding[]> {
	const bad = RULES.filter((rule) => !readRule(rule)[1].global).map(ruleSummary);
	if (bad.length === 0) return [];
	return [
		finding(
			"fm-rules-engine-regex-missing-g-flag",
			"error",
			"Registered regex rule(s) lack the g flag — matchAll would crash the scan",
			{
				rules: bad.join(", "),
				fix: "src/support/rules/rules.ts — add the g flag to these patterns",
			},
			{ autoFixable: false },
		),
	];
}
async function detectNotBun(): Promise<DoctorFinding[]> {
	if (process.versions.bun) return [];
	return [
		finding(
			"fm-runtime-not-bun",
			"error",
			"rule-validator must run under Bun",
			{
				runtime_node: process.version ?? "unknown",
			},
			{
				autoFixable: false,
				hint: "Run via the `rule-validator` bin under Bun (shebang #!/usr/bin/env bun).",
			},
		),
	];
}
async function detectDoctorDirUnwritable(ctx: DetectorContext): Promise<DoctorFinding[]> {
	if (readDetectorContext(ctx)[2]) return [];
	return [
		finding(
			"fm-io-doctor-dir-unwritable",
			"warning",
			".doctor/ is not writable — doctor runs read-only and --fix refuses",
			{
				cwd: readDetectorContext(ctx)[0],
				error: "mkdir or probe write under .doctor/ failed",
			},
			{
				autoFixable: false,
				hint: "Fix permissions on the cwd or the .doctor/ entry, then re-run.",
			},
		),
	];
}
export function duplicateNameIssues(names: readonly string[], kind: string): string[] {
	const counts = new Map<string, number>();
	for (const name of names) counts.set(name, (counts.get(name) ?? 0) + 1);
	return [...counts]
		.filter(([, n]) => n > 1)
		.map(([name]) => `${kind} registry: duplicate rule name "${name}"`);
}
/** Exposed for tests so the failure path can inject a stub registry. */
export async function runEngineSmoke(rules: readonly ASTRule[] = AST_RULES): Promise<{
	fired: string[];
	total: number;
}> {
	const analyzer = await createAnalyzer(
		{ pattern: "doctor-smoke.ts", excludePatterns: [] },
		{ listFiles: async () => ["doctor-smoke.ts"], readFile: async () => SMOKE_SOURCE },
	);
	const results = runRules({ analyzer, rules: [...rules] });
	const fired = [
		...new Set(
			results.flatMap((r) =>
				readRuleResult(r)[1].map((v) => readASTRule(readFoundViolation(v)[0])[0]),
			),
		),
	];
	const total = results.reduce((acc, r) => acc + readRuleResult(r)[1].length, 0);
	return { fired, total };
}
export async function gitignoreHasDoctorEntry(gitignorePath: string): Promise<boolean> {
	const content = await fs.readFile(gitignorePath, "utf8").catch(() => null);
	if (content === null) return false;
	return content
		.split("\n")
		.some((line) => line.trim() === ".doctor/" || line.trim() === ".doctor");
}
// oxlint-disable-next-line max-params
export function finding(
	id: string,
	severity: DoctorFinding["severity"],
	title: string,
	evidence: Record<string, string>,
	remediation: DoctorFinding["remediation"],
): DoctorFinding {
	return { id, severity, title, evidence, remediation };
}
export function ruleSummary(rule: Rule): string {
	return `${readRule(rule)[0]}(flags=${readRule(rule)[1].flags || "(none)"})`;
}
export function truncate(value: string, max: number): string {
	return value.length <= max ? value : `${value.slice(0, max)}…`;
}
export function levenshtein(a: string, b: string): number {
	const n = b.length;
	let prev = Array.from({ length: n + 1 }, (_, j) => j);
	for (let i = 1; i <= a.length; i++) {
		const curr = new Array<number>(n + 1).fill(0);
		curr[0] = i;
		for (let j = 1; j <= n; j++) {
			const cost = a.charAt(i - 1) === b.charAt(j - 1) ? 0 : 1;
			curr[j] = Math.min((curr[j - 1] ?? 0) + 1, (prev[j] ?? 0) + 1, (prev[j - 1] ?? 0) + cost);
		}
		prev = curr;
	}
	return prev[n] ?? 0;
}
