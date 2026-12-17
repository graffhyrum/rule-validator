/** Report rule findings back to the agent after it writes a file. */
import { relative, resolve } from "node:path";

type HookInput = {
	file_path?: string;
	tool_input?: { file_path?: string };
};

const CONFIG = resolve(import.meta.dir, ".oxlintrc.json");
const SKIP_PREFIXES = ["node_modules/", "benchmark/corpus/", ".git/", "dist/", "coverage/"];

const payload = JSON.parse(await Bun.stdin.text()) as HookInput;
const absolute = payload.tool_input?.file_path ?? payload.file_path;
if (absolute === undefined) {
	process.stdout.write("{}\n");
} else {
	const file = relative(process.cwd(), absolute).replaceAll("\\", "/");
	const isSource = /\.(?:ts|tsx|js|jsx|mjs|cjs)$/.test(file);
	const skipped = file.startsWith("..") || SKIP_PREFIXES.some((prefix) => file.startsWith(prefix));
	if (!isSource || skipped) {
		process.stdout.write("{}\n");
	} else {
		const run = Bun.spawnSync(
			["bun", "lint", "--no-script", "--config", CONFIG, "--format", "json", file],
			{ stdout: "pipe", stderr: "pipe" },
		);
		let context = "";
		if (run.exitCode === 0 || run.exitCode === 1) {
			const report = JSON.parse(new TextDecoder().decode(run.stdout)) as {
				diagnostics: Array<{
					code: string;
					message: string;
					labels: Array<{ span: { line: number } }>;
				}>;
			};
			if (report.diagnostics.length > 0) {
				const lines = report.diagnostics.map((diagnostic) => {
					const line = diagnostic.labels[0]?.span.line ?? 0;
					return `line ${line}: ${diagnostic.code} ${diagnostic.message}`;
				});
				context = `Quality rules found ${lines.length} issue(s) in ${file}:\n${lines.join("\n")}`;
			}
		}
		process.stdout.write(
			`${JSON.stringify(context === "" ? {} : { additional_context: context })}\n`,
		);
	}
}
