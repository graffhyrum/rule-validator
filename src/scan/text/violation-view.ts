export function readScanResult<T>(value: T) {
	const view = value as {
		readonly errorCount: T extends { errorCount?: infer V } ? V : never;
		readonly warningCount: T extends { warningCount?: infer V } ? V : never;
		readonly fileCount: T extends { fileCount?: infer V } ? V : never;
		readonly violations: T extends { violations?: infer V } ? V : never;
		readonly displayViolations: T extends { displayViolations?: infer V } ? V : never;
	};
	return [
		view.errorCount,
		view.warningCount,
		view.fileCount,
		view.violations,
		view.displayViolations,
	] as [
		typeof view.errorCount,
		typeof view.warningCount,
		typeof view.fileCount,
		typeof view.violations,
		typeof view.displayViolations,
	];
}
export function readJsonViolation<T>(value: T) {
	const view = value as {
		readonly file: T extends { file?: infer V } ? V : never;
		readonly line: T extends { line?: infer V } ? V : never;
		readonly column: T extends { column?: infer V } ? V : never;
		readonly rule: T extends { rule?: infer V } ? V : never;
		readonly severity: T extends { severity?: infer V } ? V : never;
		readonly match: T extends { match?: infer V } ? V : never;
	};
	return [view.file, view.line, view.column, view.rule, view.severity, view.match] as [
		typeof view.file,
		typeof view.line,
		typeof view.column,
		typeof view.rule,
		typeof view.severity,
		typeof view.match,
	];
}
export function readPrintableViolationRule<T>(value: T) {
	const view = value as {
		readonly name: T extends { name?: infer V } ? V : never;
		readonly severity: T extends { severity?: infer V } ? V : never;
		readonly message: T extends { message?: infer V } ? V : never;
	};
	return [view.name, view.severity, view.message] as [
		typeof view.name,
		typeof view.severity,
		typeof view.message,
	];
}
export function readPrintableViolation<T>(value: T) {
	const view = value as {
		readonly line: T extends { line?: infer V } ? V : never;
		readonly column: T extends { column?: infer V } ? V : never;
		readonly rule: T extends { rule?: infer V } ? V : never;
		readonly match: T extends { match?: infer V } ? V : never;
		readonly sourceLine: T extends { sourceLine?: infer V } ? V : never;
	};
	return [view.line, view.column, view.rule, view.match, view.sourceLine] as [
		typeof view.line,
		typeof view.column,
		typeof view.rule,
		typeof view.match,
		typeof view.sourceLine,
	];
}
export function readDisplayViolation<T>(value: T) {
	const view = value as {
		readonly file: T extends { file?: infer V } ? V : never;
	};
	return [view.file] as [typeof view.file];
}
export function readRule<T>(value: T) {
	const view = value as {
		readonly name: T extends { name?: infer V } ? V : never;
		readonly pattern: T extends { pattern?: infer V } ? V : never;
		readonly message: T extends { message?: infer V } ? V : never;
		readonly severity: T extends { severity?: infer V } ? V : never;
	};
	return [view.name, view.pattern, view.message, view.severity] as [
		typeof view.name,
		typeof view.pattern,
		typeof view.message,
		typeof view.severity,
	];
}
export function readViolation<T>(value: T) {
	const view = value as {
		readonly rule: T extends { rule?: infer V } ? V : never;
	};
	return [view.rule] as [typeof view.rule];
}
