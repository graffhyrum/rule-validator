import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";

const NODE_SHEBANG = /^#!.*(?:\/|\s|=)(?:node|deno)(?:\s|$)/;
const tsconfigSkip = new Map<string, boolean>();

export function shouldSkipFsFile(source: string, filename: string): boolean {
	if (NODE_SHEBANG.test(source)) return true;
	const tsconfig = nearestTsconfig(filename);
	if (tsconfig === undefined) return false;
	const cached = tsconfigSkip.get(tsconfig);
	if (cached !== undefined) return cached;
	const skip = readTsconfigOmitsBun(tsconfig);
	tsconfigSkip.set(tsconfig, skip);
	return skip;
}

export function nearestTsconfig(filename: string): string | undefined {
	if (filename.length === 0) return undefined;
	let dir = dirname(filename);
	for (;;) {
		const candidate = join(dir, "tsconfig.json");
		if (existsSync(candidate)) return candidate;
		const parent = dirname(dir);
		if (parent === dir) return undefined;
		dir = parent;
	}
}

export function readTsconfigOmitsBun(path: string): boolean {
	try {
		const parsed = Bun.JSONC.parse(readFileSync(path, "utf8")) as {
			readonly compilerOptions?: { readonly types?: unknown };
		};
		const types = parsed.compilerOptions?.types;
		return Array.isArray(types) && !types.includes("bun");
	} catch {
		return false;
	}
}
