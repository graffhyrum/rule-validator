import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { delimiter, join } from "node:path";

const SELECTOR_SCHEMA = "ts-quality/file-selector/v1";
const FORMATTABLE = /\.(?:tsx?|jsx?|mjs|cjs|json|md|css|html|ya?ml|toml)$/;
const SOURCE = /\.(?:tsx?|jsx?|mts|cts|mjs|cjs)$/;
const STEPDOWN = /\.(?:tsx?|mts|cts)$/;

type Selection = {
	readonly schema: string;
	readonly files: readonly string[];
};

export async function main(): Promise<number> {
	const selected = await selectStaged();
	if (selected.kind === "failed") return selected.code;
	if (selected.files.length === 0) return 0;

	const formatFiles = selected.files.filter((file) => FORMATTABLE.test(file));
	const sourceFiles = selected.files.filter((file) => SOURCE.test(file));
	const stepdownFiles = selected.files.filter((file) => STEPDOWN.test(file));

	if (formatFiles.length > 0) {
		const code = await run(["bun", "fmt", "--no-script", "--check", ...formatFiles]);
		if (code !== 0) return code;
	}
	if (sourceFiles.length > 0) {
		const code = await run(["bun", "lint", "--no-script", "--type-aware", ...sourceFiles]);
		if (code !== 0) return code;
	}

	const dir = await mkdtemp(join(tmpdir(), "pre-commit-"));
	try {
		if (sourceFiles.length > 0) {
			const list = join(dir, "source.txt");
			await Bun.write(list, `${sourceFiles.join("\n")}\n`);
			const code = await run(["bun", "src/cli.ts", "--files-from", list]);
			if (code !== 0) return code;
		}
		if (stepdownFiles.length > 0) {
			const list = join(dir, "stepdown.txt");
			await Bun.write(list, `${stepdownFiles.join("\n")}\n`);
			const code = await run(["stepdown-rule", "analyze", "--files-from", list]);
			if (code !== 0) return code;
		}
	} finally {
		await rm(dir, { recursive: true, force: true });
	}
	return 0;
}

async function selectStaged(): Promise<
	| { readonly kind: "ok"; readonly files: readonly string[] }
	| { readonly kind: "failed"; readonly code: number }
> {
	const proc = Bun.spawn(["file-selector", "--staged", "--format", "json"], {
		stdout: "pipe",
		stderr: "inherit",
		env: commandEnv(),
	});
	const stdout = await new Response(proc.stdout).text();
	const code = await proc.exited;
	if (code !== 0) return { kind: "failed", code };
	if (stdout.trim() === "") return { kind: "ok", files: [] };
	const parsed: unknown = JSON.parse(stdout);
	if (!isSelection(parsed)) {
		process.stderr.write("file-selector returned an unexpected document\n");
		return { kind: "failed", code: 2 };
	}
	return { kind: "ok", files: parsed.files };
}

function isSelection(value: unknown): value is Selection {
	if (typeof value !== "object" || value === null) return false;
	if (!("schema" in value) || !("files" in value)) return false;
	const schema = value.schema;
	const files = value.files;
	return (
		schema === SELECTOR_SCHEMA &&
		Array.isArray(files) &&
		files.every((file) => typeof file === "string")
	);
}

async function run(argv: readonly string[]): Promise<number> {
	const proc = Bun.spawn([...argv], {
		stdout: "inherit",
		stderr: "inherit",
		stdin: "inherit",
		env: commandEnv(),
	});
	return proc.exited;
}

function commandEnv(): NodeJS.ProcessEnv {
	const bin = join(process.cwd(), "node_modules", ".bin");
	return { ...process.env, PATH: `${bin}${delimiter}${process.env.PATH ?? ""}` };
}

if (import.meta.main) {
	process.exit(await main());
}
