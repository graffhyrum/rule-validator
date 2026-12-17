#!/usr/bin/env bun
/** One command from the old CLI gate to the shipped oxlint rule pack. */

import { resolve } from "node:path";
import { applyPlan } from "./apply/apply.ts";
import { buildPlan } from "./plan/build.ts";
import { formatJson, formatText } from "./report/format.ts";
import type { Report } from "./report/format.ts";

export const MIGRATE_USAGE = `Usage: rule-validator-migrate [migrate] [options] [root]
  --dry-run       print the exact plan and write nothing
  --format json   emit the plan and result as JSON
  --help          show this message

Installed: bunx @graffhyrum/rule-validator migrate [--dry-run] [root]
`;

export type CliArgs = {
	readonly dryRun: boolean;
	readonly json: boolean;
	readonly help: boolean;
	readonly root: string;
	readonly error: string | null;
};

export function parseArgs(argv: readonly string[]): CliArgs {
	const args = argv[0] === "migrate" ? argv.slice(1) : argv;
	let dryRun = false;
	let json = false;
	let help = false;
	let root = ".";
	let error: string | null = null;
	for (let index = 0; index < args.length; index += 1) {
		const arg = args[index];
		if (arg === undefined) break;
		if (arg === "--help" || arg === "-h") help = true;
		else if (arg === "--dry-run") dryRun = true;
		else if (arg === "--format=json") json = true;
		else if (arg === "--format=text") json = false;
		else if (arg === "--format") {
			const value = args[index + 1];
			if (value === "json") json = true;
			else if (value === "text") json = false;
			else error = `--format expects json or text, got ${value ?? "nothing"}`;
			index += 1;
		} else if (arg.startsWith("-")) error = `unknown argument: ${arg}`;
		else root = arg;
	}
	return { dryRun, json, help, root, error };
}

export async function main(argv: readonly string[]): Promise<number> {
	const args = parseArgs(argv);
	if (args.help) {
		process.stdout.write(MIGRATE_USAGE);
		return 0;
	}
	if (args.error !== null) {
		process.stderr.write(`${args.error}\n${MIGRATE_USAGE}`);
		return 2;
	}
	const root = resolve(args.root);
	const plan = await buildPlan(root);
	const report: Report = {
		plan,
		result: args.dryRun ? undefined : await applyPlan(root, plan),
		dryRun: args.dryRun,
	};
	process.stdout.write(args.json ? formatJson(report) : formatText(report));
	return 0;
}

if (import.meta.main) process.exit(await main(process.argv.slice(2)));
