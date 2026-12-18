import { expect, test } from "bun:test";
import {
	type Diagnostic,
	type FindingsRunner,
	readRulePackFindings,
} from "./rule-pack-findings.ts";

const A = "benchmark/corpus/a.ts";
const B = "benchmark/corpus/b.ts";
const C = "benchmark/corpus/c.ts";
const rels = [A, B, C];

const mixed: readonly Diagnostic[] = [
	{ code: "typescript(no-non-null-assertion)", filename: A },
	{ code: "typescript(no-non-null-assertion)", filename: A },
	{ code: "rv(no-wait-for-timeout)", filename: A },
	{ code: "rv(template-literals-only)", filename: B },
];

test("readRulePackFindings deduplicates pairs, maps codes, and keeps empty rels", async () => {
	const runner: FindingsRunner = async () => mixed;
	const findings = await readRulePackFindings(rels, runner);

	expect(findings.count()).toBe(3);
	expect(findings.pairs()).toEqual(
		new Set([
			`${A}|no-non-null-assertion`,
			`${A}|no-waitForTimeout`,
			`${B}|template-literals-only`,
		]),
	);
	expect(findings.rulesFor(A)).toEqual(["no-non-null-assertion", "no-waitForTimeout"]);
	expect(findings.rulesFor(C)).toEqual([]);
	expect(findings.has(A)).toBe(true);
	expect(findings.has(C)).toBe(true);
	expect(findings.has("unknown.ts")).toBe(false);
	expect(findings.countFor("no-non-null-assertion")).toBe(1);
	expect(findings.countFor("template-literals-only")).toBe(1);
	expect(findings.countFor("no-static-classes")).toBe(0);
});

test("readRulePackFindings throws on an unknown raw rule id", async () => {
	const runner: FindingsRunner = async () => [
		{ code: "rv(mystery-rule)", filename: A },
	];

	await expect(readRulePackFindings(rels, runner)).rejects.toThrow(
		"unexpected rule id rv(mystery-rule)",
	);
});

test("readRulePackFindings reports every rel with zero diagnostics", async () => {
	const runner: FindingsRunner = async () => [];
	const findings = await readRulePackFindings(rels, runner);

	for (const rel of rels) expect(findings.has(rel)).toBe(true);

	expect(findings.count()).toBe(0);
	expect(findings.pairs()).toEqual(new Set());
	expect(findings.rulesFor(A)).toEqual([]);
	expect(findings.countFor("no-non-null-assertion")).toBe(0);
});
