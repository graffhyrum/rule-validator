import pc from "picocolors";
import type { PrintableViolation } from "./index.ts";
import { readPrintableViolation, readPrintableViolationRule } from "./violation-view.ts";

export function printViolations(file: string, violations: PrintableViolation[]): void {
	console.log(pc.dim(file));
	for (const violation of violations) {
		const row = readPrintableViolation(violation);
		const rule = readPrintableViolationRule(row[2]);
		const severity = rule[1] === "error" ? pc.red("error") : pc.yellow("warning");
		console.log(`${pc.dim(`  ${row[0]}:${row[1]}`)}  ${severity}  ${rule[2]}  ${pc.dim(rule[0])}`);
		if (row[4]) {
			console.log(pc.dim(`    ${row[4]}`));
			console.log(pc.red(`    ${" ".repeat(row[1] - 1)}${"~".repeat(row[3].length)}`));
		}
	}
	console.log("");
}

export function printSummaryReport(errorCount: number, warningCount: number): void {
	const total = errorCount + warningCount;
	const errors = errorCount > 0 ? pc.red(`${errorCount} errors`) : `${errorCount} errors`;
	const warnings =
		warningCount > 0 ? pc.yellow(`${warningCount} warnings`) : `${warningCount} warnings`;
	console.log(`${pc.bold(`${total} violations`)} (${errors}, ${warnings})`);
}
