import { BACKUP_DIR } from "../plan/paths.ts";
import type { Action, ApplyResult, Plan } from "../plan/types.ts";
import { shellQuote } from "../rewrite/shell-quote.ts";

export type Report = {
	readonly plan: Plan;
	readonly result: ApplyResult | undefined;
	readonly dryRun: boolean;
	readonly root?: string;
};

export function formatText(report: Report) {
	const lines = [`rule-validator migrate${report.dryRun ? " (dry run)" : ""}`];

	lines.push(`Plan: ${report.plan.actions.length} action(s), ${report.plan.flags.length} flag(s)`);

	for (const action of report.plan.actions) lines.push(...actionLines(action));

	lines.push(...flagLines(report.plan));

	if (report.result === undefined) {
		lines.push("Dry run: nothing written.");

		return `${lines.join("\n")}\n`;
	}

	lines.push(`Applied (${report.result.applied.length}): ${list(report.result.applied)}`);

	lines.push(`Skipped (${report.result.skipped.length}): ${list(report.result.skipped)}`);

	if (report.result.rollback.length > 0 || report.result.created.length > 0)
		lines.push(...rollbackLines(report.result, report.root));
	else lines.push("Rollback: nothing to undo.");

	return `${lines.join("\n")}\n`;
}

export function formatJson(report: Report) {
	const document = {
		dryRun: report.dryRun,
		actions: report.plan.actions,
		flags: report.plan.flags,
		applied: report.result?.applied ?? [],
		skipped: report.result?.skipped ?? [],
		created: report.result?.created ?? [],
		rollback: report.result?.rollback ?? [],
	};

	return `${JSON.stringify(document, null, "\t")}\n`;
}

function actionLines(action: Action) {
	if (action.kind === "write")
		return [`  write ${action.path}`, `    + ${action.content.trimEnd()}`];

	if (action.kind === "move") return [`  move ${action.path} -> ${BACKUP_DIR}/backup/`];

	return [
		`  ${action.kind} ${action.path}`,
		`    - ${action.before.trimEnd()}`,
		`    + ${action.after.trimEnd()}`,
	];
}

function flagLines(plan: Plan) {
	if (plan.flags.length === 0) return [];

	return ["Flags:", ...plan.flags.map((flag) => `  ${flag.path}: ${flag.detail}`)];
}

function rollbackLines(result: ApplyResult, root: string | undefined) {
	const prefix = root === undefined ? "" : `cd -- ${shellQuote(root)} && `;

	return [
		"Rollback:",
		...result.rollback.map(
			(entry) => `  ${prefix}cp -- ${shellQuote(entry.backup)} ${shellQuote(entry.original)}`,
		),
		...result.created.map((path) => `  ${prefix}rm -- ${shellQuote(path)}`),
		`  ${prefix}rm -rf -- ${shellQuote(BACKUP_DIR)}`,
	];
}

function list(paths: readonly string[]) {
	return paths.length === 0 ? "none" : paths.join(", ");
}
