import { describe, expect, it } from "bun:test";
import { hookContext, hookOutput, makeLintRunner, runHook } from "./rules-after-edit.ts";
import type { LintRun, Spawn } from "./rules-after-edit.ts";

const CWD = "/work/app";
const FILE = "/work/app/src/a.ts";
const CONFIG = "/pack/.oxlintrc.json";

function report(diagnostics: unknown[]): LintRun {
	return {
		exitCode: 1,
		stdout: new TextEncoder().encode(JSON.stringify({ diagnostics })),
	};
}

function diagnostic(code: string, message: string, line: number) {
	return { code, message, labels: [{ span: { line } }] };
}

describe("rules-after-edit hook", () => {
	it("emits an empty object when no file is given", () => {
		expect(runHook({}, () => report([]), CWD)).toBe("{}\n");
	});

	it("prefers tool_input.file_path and reports findings", () => {
		let seen: { readonly file: string; readonly config: string } | undefined;
		const context = hookContext(
			{ file_path: "/work/app/ignored.ts", tool_input: { file_path: FILE } },
			(file, config) => {
				seen = { file, config };
				return report([
					diagnostic("rv/no-raw-response-in-elysia", "raw response", 7),
					diagnostic("rv/type-predicate-name", "bad guard", 12),
				]);
			},
			CWD,
			CONFIG,
		);
		expect(seen).toEqual({ file: "src/a.ts", config: CONFIG });
		expect(context).toContain("Quality rules found 2 issue(s) in src/a.ts");
		expect(context).toContain("line 7: rv/no-raw-response-in-elysia raw response");
		expect(context).toContain("line 12: rv/type-predicate-name bad guard");
		expect(JSON.parse(hookOutput(context))).toEqual({ additional_context: context });
	});

	it("falls back to the top-level file_path", () => {
		let seen: string | undefined;
		hookContext({ file_path: FILE }, (file) => {
			seen = file;
			return report([]);
		}, CWD);
		expect(seen).toBe("src/a.ts");
	});

	it("skips non-source files, outside files, and ignored prefixes", () => {
		const lint = () => report([diagnostic("rv/x", "y", 1)]);
		expect(hookContext({ file_path: "/work/app/notes.md" }, lint, CWD)).toBe("");
		expect(hookContext({ file_path: "/work/other/a.ts" }, lint, CWD)).toBe("");
		expect(hookContext({ file_path: "/work/app/node_modules/pkg/a.ts" }, lint, CWD)).toBe("");
	});

	it("ignores lint exits other than zero or one", () => {
		expect(hookContext({ file_path: FILE }, () => ({ exitCode: 2, stdout: new Uint8Array() }), CWD)).toBe(
			"",
		);
	});

	it("returns an empty object for a clean report", () => {
		expect(runHook({ file_path: FILE }, () => report([]), CWD)).toBe("{}\n");
	});

	it("wraps a non-empty context in additional_context", () => {
		expect(hookOutput("found")).toBe('{"additional_context":"found"}\n');
	});

	it("builds a runner that passes the config and file to spawn", () => {
		let seen: { readonly argv: readonly string[]; readonly options: unknown } | undefined;
		const spawn: Spawn = ({ cmd, stdout, stderr }) => {
			seen = { argv: cmd, options: { stdout, stderr } };
			return report([]);
		};
		const run = makeLintRunner(spawn)("src/a.ts", CONFIG);
		expect(seen?.argv).toEqual([
			"bun",
			"lint",
			"--no-script",
			"--config",
			CONFIG,
			"--format",
			"json",
			"src/a.ts",
		]);
		expect(seen?.options).toEqual({ stdout: "pipe", stderr: "pipe" });
		expect(run.exitCode).toBe(1);
	});

	it("reads the payload and emits a hook response through the local wrapper", async () => {
		const run = Bun.spawn(["bun", ".cursor/hooks/rules-after-edit.ts"], {
			stdin: new Blob([`${JSON.stringify({ file_path: "README.md" })}\n`]),
			stdout: "pipe",
			stderr: "pipe",
		});
		const stdout = await new Response(run.stdout).text();
		expect(await run.exited).toBe(0);
		expect(stdout).toBe("{}\n");
	});
});
