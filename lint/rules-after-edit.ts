/** Report rule findings back to the agent after it writes a file. */
import { relative, resolve } from "node:path";

export type HookInput = {
	file_path?: string;
	tool_input?: { file_path?: string };
};

export type LintRun = {
	readonly exitCode: number | null;
	readonly stdout: Uint8Array | undefined;
};

export type LintRunner = (file: string, config: string) => LintRun;

export type Spawn = (options: {
	readonly cmd: string[];
	readonly stdout: "pipe";
	readonly stderr: "pipe";
}) => LintRun;

type Diagnostic = {
	readonly code: string;
	readonly message: string;
	readonly labels: readonly { readonly span: { readonly line: number } }[];
};

const CONFIG = resolve(import.meta.dir, ".oxlintrc.json");
const SKIP_PREFIXES = ["node_modules/", "benchmark/corpus/", ".git/", "dist/", "coverage/"];

export function makeLintRunner(spawn: Spawn): LintRunner {
	return (file, config) =>
		spawn({
			cmd: ["bun", "lint", "--no-script", "--config", config, "--format", "json", file],
			stdout: "pipe",
			stderr: "pipe",
		});
}

export function hookContext(
	input: HookInput,
	lint: LintRunner,
	cwd: string,
	config = CONFIG,
): string {
	const absolute = input.tool_input?.file_path ?? input.file_path;
	if (absolute === undefined) return "";
	const file = relative(cwd, absolute).replaceAll("\\", "/");
	const isSource = /\.(?:ts|tsx|js|jsx|mjs|cjs)$/.test(file);
	const skipped = file.startsWith("..") || SKIP_PREFIXES.some((prefix) => file.startsWith(prefix));
	if (!isSource || skipped) return "";

	const run = lint(file, config);
	if (run.exitCode !== 0 && run.exitCode !== 1) return "";
	const report = JSON.parse(new TextDecoder().decode(run.stdout ?? new Uint8Array())) as {
		readonly diagnostics: readonly Diagnostic[];
	};
	const lines = report.diagnostics.map((diagnostic) => {
		const line = diagnostic.labels[0]?.span.line ?? 0;
		return `line ${line}: ${diagnostic.code} ${diagnostic.message}`;
	});
	if (lines.length === 0) return "";
	return `Quality rules found ${lines.length} issue(s) in ${file}:\n${lines.join("\n")}`;
}

export function hookOutput(context: string): string {
	return `${JSON.stringify(context === "" ? {} : { additional_context: context })}\n`;
}

export function runHook(input: HookInput, lint: LintRunner, cwd: string): string {
	return hookOutput(hookContext(input, lint, cwd));
}

if (import.meta.main) {
	const payload = JSON.parse(await Bun.stdin.text()) as HookInput;
	process.stdout.write(runHook(payload, makeLintRunner(Bun.spawnSync), process.cwd()));
}
