import { describe, expect, it } from "bun:test";
import { rewriteText } from "../rewrite/text.ts";

describe("quoted v1 command boundaries", () => {
	it("replaces a quoted runner without leaving the old one", () => {
		expect(rewriteText('"bunx rule-validator --files src/a.ts"').after).toBe(
			`"bun lint --no-script --deny-warnings 'src/a.ts'"`,
		);
	});

	it("consumes the closing quote of a quoted file argument", () => {
		expect(rewriteText('rule-validator --files "src/a.ts"').after).toBe(
			"bun lint --no-script --deny-warnings 'src/a.ts'",
		);
	});

	it("consumes the closing quote of a quoted files-from argument", () => {
		expect(rewriteText('rule-validator --files-from "x.txt"').after).toBe(
			"bun scripts/rule-validator-gate.ts 'x.txt'",
		);
	});

	it("leaves a source delimiter quote outside the replaced span", () => {
		expect(rewriteText(`bunx rule-validator --files src/a.ts"`).after).toBe(
			`bun lint --no-script --deny-warnings 'src/a.ts'"`,
		);
	});
});
