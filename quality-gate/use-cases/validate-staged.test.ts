import { expect, test } from "bun:test";
import { decideChecks, partialPaths, readSelection } from "./validate-staged.ts";

test("partialPaths keeps only lines with both index and worktree columns dirty", () => {
	const porcelain = [
		"MM src/a.ts",
		" M src/b.ts",
		"?? new.txt",
		"A  src/c.ts",
		"M",
		"",
	].join("\n");

	expect(partialPaths(porcelain)).toEqual(["src/a.ts"]);
});

test("readSelection covers empty, valid, and unexpected documents", () => {
	const empty = readSelection("");
	expect(empty).toEqual({ kind: "ok", files: [] });

	const valid = readSelection(
		JSON.stringify({
			schema: "ts-quality/file-selector/v1",
			files: ["src/a.ts", "README.md"],
		}),
	);
	expect(valid).toEqual({ kind: "ok", files: ["src/a.ts", "README.md"] });

	const unexpected = readSelection(
		JSON.stringify({ schema: "other/schema/v1", files: ["src/a.ts"] }),
	);
	expect(unexpected).toEqual({ kind: "failed", code: 2 });

	const badFiles = readSelection(
		JSON.stringify({ schema: "ts-quality/file-selector/v1", files: [1] }),
	);
	expect(badFiles).toEqual({ kind: "failed", code: 2 });
});

test("decideChecks partitions formattable, source, stepdown, and test files", () => {
	const checks = decideChecks([
		"src/app.ts",
		"src/app.test.ts",
		"quality-gate/use-cases/gate.ts",
		"README.md",
		"docs/notes.txt",
		"benchmark/corpus/data.json",
	]);

	expect(checks.formatFiles()).toEqual([
		"src/app.ts",
		"src/app.test.ts",
		"quality-gate/use-cases/gate.ts",
		"README.md",
		"benchmark/corpus/data.json",
	]);
	expect(checks.sourceFiles()).toEqual([
		"src/app.ts",
		"src/app.test.ts",
		"quality-gate/use-cases/gate.ts",
	]);
	expect(checks.stepdownFiles()).toEqual([
		"src/app.ts",
		"src/app.test.ts",
		"quality-gate/use-cases/gate.ts",
	]);
	expect(checks.hasTestFile()).toBe(true);

	const noTests = decideChecks(["src/app.ts", "README.md"]);
	expect(noTests.hasTestFile()).toBe(false);
});
