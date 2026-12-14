// Verify the packed tarball: `bun scripts/pack/smoke-packed.ts`
// Requires Node 26 as `node` on PATH. Exit 0 means --help and both package imports succeeded.
import { mkdir, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

const ROOT = join(import.meta.dir, "..", "..");

if (import.meta.main) {
	process.exit(await main());
}

async function main(): Promise<number> {
	const scratch = await mkdtemp(join(tmpdir(), "rv-pack-smoke-"));
	try {
		return await smokePacked(scratch);
	} finally {
		await rm(scratch, { recursive: true, force: true });
	}
}

async function smokePacked(scratch: string): Promise<number> {
	const built = await run(ROOT, ["bun", "run", "build"]);
	if (built !== 0) return built;
	const tarball = await packTarball(scratch);
	if (tarball === null) return 1;
	const app = join(scratch, "app");
	await mkdir(app);
	await Bun.write(join(app, "package.json"), '{ "private": true }\n');
	const installed = await run(app, ["npm", "install", "--ignore-scripts", tarball]);
	if (installed !== 0) return installed;
	const helped = await run(app, [join(app, "node_modules", ".bin", "rule-validator"), "--help"]);
	if (helped !== 0) return helped;
	return importEntries(app);
}

async function importEntries(app: string): Promise<number> {
	const version = await capture(app, ["node", "--version"]);
	if (version.exitCode !== 0) return version.exitCode;
	if (!version.stdout.startsWith("v26.")) {
		process.stderr.write(`smoke-packed: node is ${version.stdout.trim()}, need v26\n`);
		return 1;
	}
	const probe = join(app, "import-entries.mjs");
	await Bun.write(
		probe,
		'import "@graffhyrum/rule-validator";\nimport "@graffhyrum/rule-validator/cli";\n',
	);
	const nodeImport = await capture(app, ["node", probe]);
	if (nodeImport.exitCode !== 0) return reportImport("node", nodeImport);
	if (nodeImport.stdout.length > 0) return reportImport("node", nodeImport);
	const bunImport = await capture(app, ["bun", probe]);
	if (bunImport.exitCode !== 0 || bunImport.stdout.length > 0)
		return reportImport("bun", bunImport);
	return 0;
}

function reportImport(runtime: string, result: Captured): number {
	process.stderr.write(`smoke-packed: ${runtime} import failed\n${result.stderr}${result.stdout}`);
	return result.exitCode === 0 ? 1 : result.exitCode;
}

async function packTarball(scratch: string): Promise<string | null> {
	const packed = await capture(ROOT, ["npm", "pack", "--json", "--pack-destination", scratch]);
	if (packed.exitCode !== 0) {
		process.stderr.write(packed.stderr);
		return null;
	}
	const filename = readFilename(packed.stdout);
	if (filename === null) {
		process.stderr.write("smoke-packed: npm pack did not return a filename\n");
		return null;
	}
	return join(scratch, filename);
}

async function run(cwd: string, command: readonly string[]): Promise<number> {
	const proc = Bun.spawn([...command], { cwd, stdout: "inherit", stderr: "inherit" });
	return proc.exited;
}

async function capture(cwd: string, command: readonly string[]): Promise<Captured> {
	const proc = Bun.spawn([...command], { cwd, stdout: "pipe", stderr: "pipe" });
	const stdout = await new Response(proc.stdout).text();
	const stderr = await new Response(proc.stderr).text();
	return { exitCode: await proc.exited, stdout, stderr };
}

function readFilename(stdout: string): string | null {
	const parsed: unknown = JSON.parse(sliceJsonArray(stdout));
	const entry = Array.isArray(parsed) ? parsed[0] : parsed;
	if (typeof entry !== "object" || entry === null || !("filename" in entry)) return null;
	if (typeof entry.filename !== "string" || entry.filename.length === 0) return null;
	return entry.filename;
}

function sliceJsonArray(stdout: string): string {
	const start = stdout.indexOf("[");
	const end = stdout.lastIndexOf("]");
	if (start === -1 || end < start) return "[]";
	return stdout.slice(start, end + 1);
}

type Captured = {
	readonly exitCode: number;
	readonly stdout: string;
	readonly stderr: string;
};
