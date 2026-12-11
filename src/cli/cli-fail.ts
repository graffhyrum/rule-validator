import { UsageError } from "../file-contract/record/path-key.ts";

export function failUsage(message: string): never {
	console.error(`rule-validator: ${message}`);
	process.exit(2);
}
export function handleFatal(error: unknown, reportJson: boolean): never {
	const message = error instanceof Error ? error.message : String(error);
	console.error(`rule-validator: ${message}`);
	let code = 1;
	if (error instanceof UsageError) code = 2;
	else if (reportJson) code = 2;
	process.exit(code);
}
