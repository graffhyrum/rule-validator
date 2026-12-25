import { describe, expect, it } from "bun:test";
import type { Command } from "../scan/usage.ts";
import { replacement, WRAPPER_SOURCE } from "./command.ts";
import { rewriteText } from "./text.ts";

function command(overrides: Partial<Command>): Command {
	return {
		start: 0,
		end: 0,
		files: [],
		filesFrom: null,
		unconvertible: [],
		recognized: true,
		...overrides,
	};
}

describe("gate command rewrite", () => {
	it("keeps explicit files when a generated list is present", () => {
		expect(replacement(command({ filesFrom: ".gate-files.txt", files: ["src/extra.ts"] }))).toBe(
			"bun scripts/rule-validator-gate.ts '.gate-files.txt' 'src/extra.ts'",
		);
	});

	it("shell-quotes each path so metacharacters stay literal", () => {
		expect(replacement(command({ files: ["a b.ts", "it's $(boom).ts"] }))).toBe(
			"bun lint --no-script --deny-warnings 'a b.ts' 'it'\\''s $(boom).ts'",
		);
	});

	it("passes extra argv through the generated wrapper", () => {
		expect(WRAPPER_SOURCE).toContain("...process.argv.slice(3)");
		expect(WRAPPER_SOURCE).toContain("process.exit(run.success ? 0 : 1)");
		expect(WRAPPER_SOURCE).not.toContain("exitCode ?? 0");
	});

	it("flags a backslash-continued command for manual migration", () => {
		const text = "rule-validator --files src/a.ts \\\n  src/b.ts\n";
		const result = rewriteText(text);
		expect(result.after).toBe(text);
		expect(result.flags).toContain("line continuation needs manual migration");
	});

	it("flags a command that follows a continuation", () => {
		const text = "PREFIX=1 \\\nrule-validator --files src/a.ts\n";
		const result = rewriteText(text);
		expect(result.after).toBe(text);
		expect(result.flags.length).toBeGreaterThan(0);
	});
});
