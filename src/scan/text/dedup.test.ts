// Unit tests for deduplicateDisplayViolations and deduplicateJsonViolations.
// Verifies key collision handling and regex-over-AST preference.
import path from "node:path";
import { describe, expect, it } from "bun:test";
import { deduplicateDisplayViolations, deduplicateJsonViolations } from "./scan-dedup.ts";
import type { DisplayViolation, JsonViolation } from "./index.ts";
import { asRelativePosix } from "../../support/paths/paths.ts";
import { readDisplayViolation, readJsonViolation, readPrintableViolation } from "./violation-view.ts";


function makeDisplay(overrides: Partial<DisplayViolation> = {}): DisplayViolation {
	return {
		file: asRelativePosix("src/foo.ts"),
		line: 1,
		column: 1,
		rule: { name: "no-any-types", message: "msg", severity: "error" },
		match: "any",
		...overrides,
	};
}

function makeJson(overrides: Partial<JsonViolation> = {}): JsonViolation {
	return {
		file: asRelativePosix("src/foo.ts"),
		line: 1,
		column: 1,
		rule: "no-any-types",
		message: "msg",
		severity: "error",
		match: "any",
		...overrides,
	};
}

describe("deduplicateDisplayViolations", () => {
	it("deduplicates same file+line+col+rule", () => {
		const a = makeDisplay();
		const b = makeDisplay({ match: "other" });
		const result = deduplicateDisplayViolations([a], [b]);
		expect(result).toHaveLength(1);
	});

	it("keeps both when key differs by line", () => {
		const a = makeDisplay({ line: 1 });
		const b = makeDisplay({ line: 2 });
		const result = deduplicateDisplayViolations([a], [b]);
		expect(result).toHaveLength(2);
	});

	it("keeps both when key differs by rule name", () => {
		const a = makeDisplay({ rule: { name: "rule-a", message: "m", severity: "error" } });
		const b = makeDisplay({ rule: { name: "rule-b", message: "m", severity: "error" } });
		const result = deduplicateDisplayViolations([a], [b]);
		expect(result).toHaveLength(2);
	});

	it("regex entry wins over AST on collision (sourceLine present on regex)", () => {
		const regex = makeDisplay({ sourceLine: "const x: any = 1" });
		const ast = makeDisplay();
		const result = deduplicateDisplayViolations([regex], [ast]);
		expect(result).toHaveLength(1);
		expect((() => { const _v = result[0]; return _v == null ? undefined : readPrintableViolation(_v)[4]; })()).toBe("const x: any = 1");
	});

	it("keeps the regex entry when the AST entry also has sourceLine", () => {
		const regex = makeDisplay({ match: "regex", sourceLine: "regex line" });
		const ast = makeDisplay({ match: "ast", sourceLine: "ast line" });
		const result = deduplicateDisplayViolations([regex], [ast]);
		expect(result).toHaveLength(1);
		expect((() => { const _v = result[0]; return _v == null ? undefined : readPrintableViolation(_v)[3]; })()).toBe("regex");
		expect((() => { const _v = result[0]; return _v == null ? undefined : readPrintableViolation(_v)[4]; })()).toBe("regex line");
	});

	it("regex entry wins even when only the AST hit has sourceLine", () => {
		const regex = makeDisplay({ match: "regex-hit" });
		const ast = makeDisplay({ sourceLine: "ast line", match: "ast-hit" });
		const result = deduplicateDisplayViolations([regex], [ast]);
		expect(result).toHaveLength(1);
		expect((() => { const _v = result[0]; return _v == null ? undefined : readPrintableViolation(_v)[3]; })()).toBe("regex-hit");
		expect((() => { const _v = result[0]; return _v == null ? undefined : readPrintableViolation(_v)[4]; })()).toBeUndefined();
	});

	it("normalizes absolute file path to relative", () => {
		const abs = makeDisplay({ file: asRelativePosix(path.join(process.cwd(), "src", "foo.ts")) });
		const result = deduplicateDisplayViolations([abs], []);
		expect((() => { const _v = result[0]; return _v == null ? undefined : readDisplayViolation(_v)[0]; })() as string).toBe("src/foo.ts");
	});
});

describe("deduplicateJsonViolations", () => {
	it("deduplicates same file+line+col+rule", () => {
		const a = makeJson();
		const b = makeJson({ match: "other" });
		const result = deduplicateJsonViolations([a], [b]);
		expect(result).toHaveLength(1);
	});

	it("keeps both when key differs by column", () => {
		const a = makeJson({ column: 1 });
		const b = makeJson({ column: 5 });
		const result = deduplicateJsonViolations([a], [b]);
		expect(result).toHaveLength(2);
	});

	it("regex entry preferred over AST on collision", () => {
		const regex = makeJson({ match: "regex-match" });
		const ast = makeJson({ match: "ast-match" });
		const result = deduplicateJsonViolations([regex], [ast]);
		expect(result).toHaveLength(1);
		expect(readJsonViolation(((result[0] as JsonViolation)))[5]).toBe("regex-match");
	});

	it("AST entry kept when no regex collision", () => {
		const ast = makeJson({ line: 10 });
		const result = deduplicateJsonViolations([], [ast]);
		expect(result).toHaveLength(1);
	});

	it("normalizes absolute and backslash paths before dedup", () => {
		const abs = makeJson({ file: asRelativePosix(path.join(process.cwd(), "src", "foo.ts")) });
		const slash = makeJson({ file: asRelativePosix("src\\foo.ts"), match: "other" });
		const result = deduplicateJsonViolations([abs], [slash]);
		expect(result).toHaveLength(1);
		expect((() => { const _v = result[0]; return _v == null ? undefined : readJsonViolation(_v)[0]; })() as string).toBe("src/foo.ts");
	});
});
