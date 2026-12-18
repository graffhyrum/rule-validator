import { resolve } from "node:path";

export type DetectedConfig =
	| { readonly form: "json" | "jsonc" | "ts"; readonly path: string; readonly text: string }
	| { readonly form: "none" }
	| { readonly form: "ambiguous"; readonly paths: readonly string[] };

const CANDIDATES = [
	{ path: ".oxlintrc.json", form: "json" },
	{ path: ".oxlintrc.jsonc", form: "jsonc" },
	{ path: "oxlint.config.ts", form: "ts" },
] as const;

export async function detectConfig(root: string): Promise<DetectedConfig> {
	const present: { readonly path: string; readonly form: "json" | "jsonc" | "ts" }[] = [];
	for (const candidate of CANDIDATES) {
		if (await exists(root, candidate.path)) present.push(candidate);
	}
	if (present.length === 0) return { form: "none" };
	if (present.length > 1) return { form: "ambiguous", paths: present.map((entry) => entry.path) };
	const found = present[0];
	if (found === undefined) return { form: "none" };
	return { form: found.form, path: found.path, text: await read(root, found.path) };
}

async function exists(root: string, path: string): Promise<boolean> {
	return Bun.file(resolve(root, path)).exists();
}

async function read(root: string, path: string): Promise<string> {
	return Bun.file(resolve(root, path)).text();
}
