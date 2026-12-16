import { beforeAll, expect, test } from "bun:test";
import { rm } from "node:fs/promises";
import { join } from "node:path";
import packageJson from "../../package.json";

const ROOT = join(import.meta.dir, "..", "..");
const MAX_UNPACKED_BYTES = 500 * 1024;
const MAX_DIST_FILE_BYTES = 200 * 1024;

let report: PackReport;

beforeAll(async () => {
	await rm(join(ROOT, "dist"), { recursive: true, force: true });
	const built = await run(["bun", "run", "build"]);
	expect(built.exitCode, built.stderr).toBe(0);
	const packed = await run(["npm", "pack", "--dry-run", "--json"]);
	expect(packed.exitCode, packed.stderr).toBe(0);
	report = readPackReport(packed.stdout);
});

test("packed tarball stays under the size budget", () => {
	expect(report.unpackedSize).toBeLessThan(MAX_UNPACKED_BYTES);
	for (const file of report.files) {
		if (!file.path.startsWith("dist/")) continue;
		expect(file.size, file.path).toBeLessThan(MAX_DIST_FILE_BYTES);
	}
	for (const target of packagedExportPaths()) {
		const present = report.files.some((file) => file.path === target);
		expect(present, target).toBe(true);
	}
});

function packagedExportPaths(): readonly string[] {
	const paths: string[] = [];
	for (const target of Object.values(packageJson.exports)) {
		paths.push(target.replace(/^\.\//, ""));
	}
	return paths;
}

async function run(command: readonly string[]): Promise<CommandOutput> {
	const proc = Bun.spawn([...command], {
		cwd: ROOT,
		stdout: "pipe",
		stderr: "pipe",
	});
	const stdout = await new Response(proc.stdout).text();
	const stderr = await new Response(proc.stderr).text();
	return { exitCode: await proc.exited, stdout, stderr };
}

function readPackReport(stdout: string): PackReport {
	const parsed: unknown = JSON.parse(sliceJsonArray(stdout));
	const entry = firstRecord(parsed);
	if (entry === null || typeof entry.unpackedSize !== "number" || !Array.isArray(entry.files)) {
		throw new Error("npm pack --json did not return a pack report");
	}
	return {
		unpackedSize: entry.unpackedSize,
		files: entry.files.map(readPackFile),
	};
}

function readPackFile(value: unknown): PackFile {
	if (!isPackFile(value)) throw new Error("npm pack --json file entry is missing path or size");
	return value;
}

function isPackFile(value: unknown): value is PackFile {
	if (typeof value !== "object" || value === null) return false;
	if (!("path" in value) || !("size" in value)) return false;
	return typeof value.path === "string" && typeof value.size === "number";
}

function firstRecord(value: unknown): Record<string, unknown> | null {
	const entry = Array.isArray(value) ? value[0] : value;
	if (typeof entry !== "object" || entry === null || Array.isArray(entry)) return null;
	return entry;
}

function sliceJsonArray(stdout: string): string {
	const start = stdout.indexOf("[");
	const end = stdout.lastIndexOf("]");
	if (start === -1 || end < start) {
		throw new Error(`npm pack --json returned no JSON array:\n${stdout}`);
	}
	return stdout.slice(start, end + 1);
}

type CommandOutput = {
	readonly exitCode: number;
	readonly stdout: string;
	readonly stderr: string;
};

type PackFile = {
	readonly path: string;
	readonly size: number;
};

type PackReport = {
	readonly unpackedSize: number;
	readonly files: readonly PackFile[];
};
