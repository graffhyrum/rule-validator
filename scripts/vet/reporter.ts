import type { GateEvent, GateOutcome } from "./gate-plan.ts";
import type { StepRowState, StepStatus } from "./step-result.ts";

export type ReporterMode = "quiet" | "tty" | "stream";

export type WritableTarget = {
	readonly write: (chunk: string) => unknown;
	readonly isTTY?: boolean;
	readonly columns?: number;
	readonly rows?: number;
};

export type ReporterOptions = {
	readonly mode?: ReporterMode | "auto";
	readonly stream?: WritableTarget;
	readonly stdout?: { readonly write: (chunk: string) => unknown };
	readonly env?: Readonly<Record<string, string | undefined>>;
	readonly nowNs?: () => number;
	readonly tickIntervalMs?: number;
};

export type Reporter = {
	readonly onEvent: (event: GateEvent) => void;
	readonly dispose: () => void;
};

const CURSOR_HIDE = "\x1b[?25l";
const CURSOR_SHOW = "\x1b[?25h";
const SPINNER_FRAMES = ["⠋", "⠙", "⠹", "⠸", "⠼", "⠴", "⠦", "⠧", "⠇", "⠏"];
const ANSI_RESET = "\x1b[0m";
const ANSI_GREEN = "\x1b[32m";
const ANSI_RED = "\x1b[31m";
const ANSI_YELLOW = "\x1b[33m";
const ANSI_CYAN = "\x1b[36m";
const ANSI_DIM = "\x1b[90m";

export function createReporter(options: ReporterOptions = {}): Reporter {
	const stream = options.stream ?? process.stderr;
	const stdout = options.stdout ?? process.stdout;
	const env = options.env ?? process.env;
	const nowNs = options.nowNs ?? defaultNowNs;
	const tickIntervalMs = options.tickIntervalMs ?? 100;
	const useColor = !(env.NO_COLOR !== undefined && env.NO_COLOR !== "");

	let resolvedMode: ReporterMode =
		options.mode !== undefined && options.mode !== "auto" ? options.mode : "quiet";
	let gateStartedAtNs = nowNs();
	let rows: StepRowState[] = [];
	let rowsById = new Map<string, StepRowState>();
	let renderedLineCount = 0;
	let spinnerIndex = 0;
	let cursorHidden = false;
	let disposed = false;
	let ticker: ReturnType<typeof setInterval> | undefined;

	const stopTicker = () => {
		if (ticker === undefined) return;
		clearInterval(ticker);
		ticker = undefined;
	};

	const restoreCursor = () => {
		if (!cursorHidden) return;
		stream.write(CURSOR_SHOW);
		cursorHidden = false;
	};

	const renderTty = (finalSummary?: string) => {
		const currentNs = nowNs();
		const maxWidth = Math.max(20, (stream.columns ?? 80) - 1);
		const frame = formatTtyFrame({
			rows,
			gateStartedAtNs,
			currentNs,
			spinnerIndex,
			maxWidth,
			useColor,
			renderedLineCount,
			finalSummary,
		});
		stream.write(frame.output);
		renderedLineCount = frame.lineCount;
	};

	const handleStart = (event: Extract<GateEvent, { readonly type: "gate:started" }>) => {
		resolvedMode = resolveDisplayMode({
			requested: options.mode,
			stream,
			env,
			stepCount: event.steps.length,
		});
		gateStartedAtNs = nowNs();
		rows = event.steps.map((step) => ({ ...step, status: "pending" }));
		rowsById = new Map(rows.map((row) => [row.id, row]));

		if (resolvedMode === "tty") {
			stream.write(CURSOR_HIDE);
			cursorHidden = true;
			renderTty();
			ticker = setInterval(() => {
				spinnerIndex = nextSpinnerIndex(spinnerIndex);
				renderTty();
			}, tickIntervalMs);
			return;
		}

		if (resolvedMode === "stream") {
			stream.write(`vet: running ${event.steps.length} checks\n`);
		}
	};

	const handleFinished = (outcome: GateOutcome) => {
		stopTicker();

		if (!outcome.ok && outcome.reason === "invalid-plan") {
			restoreCursor();
			stream.write(`vet: invalid plan: ${outcome.planError}\n`);
			return;
		}

		const summaryLine = formatSummaryLine(outcome, rows.length);

		if (resolvedMode === "tty") {
			renderTty(summaryLine);
			restoreCursor();
			writeFailures(outcome, stream, stdout);
			return;
		}

		if (resolvedMode === "stream") {
			stream.write(`${summaryLine}\n`);
			writeFailures(outcome, stream, stdout);
			return;
		}

		if (!outcome.ok) {
			writeFailures(outcome, stream, stdout);
		}
	};

	return {
		onEvent: (event) => {
			if (disposed) return;

			switch (event.type) {
				case "gate:started":
					handleStart(event);
					return;

				case "step:started": {
					const row = rowsById.get(event.id);
					if (row !== undefined) {
						row.status = "running";
						row.startedAtNs = nowNs();
					}
					if (resolvedMode === "tty") {
						renderTty();
					} else if (resolvedMode === "stream" && event.kind === "exclusive") {
						stream.write(`▸ ${event.label}...\n`);
					}
					return;
				}

				case "step:finished": {
					const row = rowsById.get(event.id);
					if (row !== undefined) {
						row.status = event.status;
						row.durationMs = event.durationMs;
					}
					if (resolvedMode === "tty") {
						renderTty();
					} else if (resolvedMode === "stream") {
						stream.write(
							`${statusGlyph(event.status)} ${event.label} (${formatDuration(event.durationMs)})\n`,
						);
					}
					return;
				}

				case "step:skipped": {
					const row = rowsById.get(event.id);
					if (row !== undefined) {
						row.status = "skipped";
						row.durationMs = 0;
					}
					if (resolvedMode === "tty") {
						renderTty();
					} else if (resolvedMode === "stream") {
						stream.write(`${statusGlyph("skipped")} ${event.label} (skipped)\n`);
					}
					return;
				}

				case "gate:finished":
					handleFinished(event.outcome);
					return;

				default: {
					const _exhaustive: never = event;
					return _exhaustive;
				}
			}
		},
		dispose: () => {
			if (disposed) return;
			disposed = true;
			stopTicker();
			restoreCursor();
		},
	};
}

function resolveDisplayMode(input: {
	readonly requested?: ReporterMode | "auto";
	readonly stream: WritableTarget;
	readonly env: Readonly<Record<string, string | undefined>>;
	readonly stepCount: number;
}): ReporterMode {
	if (input.requested !== undefined && input.requested !== "auto") {
		return input.requested;
	}
	if (input.stream.isTTY !== true) return "stream";
	if (Boolean(input.env.CI) || input.env.TERM === "dumb") return "stream";
	if (input.stream.rows !== undefined && input.stream.rows < input.stepCount + 3) {
		return "stream";
	}
	return "tty";
}

function writeFailures(
	outcome: GateOutcome,
	stream: WritableTarget,
	stdout: { readonly write: (chunk: string) => unknown },
): void {
	if (outcome.ok) return;
	for (const failure of outcome.failures) {
		stream.write(`vet: step "${failure.label}" failed (exit ${failure.exitCode})\n`);
		if (failure.stdout.length > 0) stdout.write(failure.stdout);
		if (failure.stderr.length > 0) stream.write(failure.stderr);
	}
}

function defaultNowNs(): number {
	return Bun.nanoseconds();
}

function formatTtyFrame(input: {
	readonly rows: readonly StepRowState[];
	readonly gateStartedAtNs: number;
	readonly currentNs: number;
	readonly spinnerIndex: number;
	readonly maxWidth: number;
	readonly useColor: boolean;
	readonly renderedLineCount: number;
	readonly finalSummary?: string;
}): { readonly output: string; readonly lineCount: number } {
	const lines: string[] = [];
	const headerText =
		input.finalSummary ??
		formatLiveHeader(input.rows, nsToMs(input.currentNs - input.gateStartedAtNs));
	lines.push(clampText(headerText, input.maxWidth));

	for (const row of input.rows) {
		lines.push(
			formatTtyRow({
				row,
				currentNs: input.currentNs,
				spinnerIndex: input.spinnerIndex,
				maxWidth: input.maxWidth,
				useColor: input.useColor,
			}),
		);
	}

	const moveUp = input.renderedLineCount > 0 ? `\x1b[${input.renderedLineCount}A` : "";
	const body = lines.map((line) => `\x1b[2K${line}\n`).join("");
	return {
		output: `${moveUp}${body}`,
		lineCount: lines.length,
	};
}

function formatSummaryLine(outcome: GateOutcome, stepCount: number): string {
	let passedCount = 0;
	for (const step of outcome.steps) {
		if (step.status === "passed") passedCount += 1;
	}
	const totalCount = outcome.steps.length > 0 ? outcome.steps.length : stepCount;
	const duration = formatDuration(outcome.totalDurationMs);

	if (outcome.ok) {
		return `vet: ${passedCount}/${totalCount} checks passed (${duration})`;
	}
	if (outcome.reason === "aborted") {
		return `vet: aborted (${passedCount}/${totalCount} passed, ${duration})`;
	}
	return `vet: ${outcome.failures.length} failed, ${passedCount}/${totalCount} passed (${duration})`;
}

function nextSpinnerIndex(current: number): number {
	return (current + 1) % SPINNER_FRAMES.length;
}

function formatLiveHeader(rows: readonly StepRowState[], elapsedMs: number): string {
	let doneCount = 0;
	for (const row of rows) {
		if (row.status !== "pending" && row.status !== "running") {
			doneCount += 1;
		}
	}
	return `vet: ${doneCount}/${rows.length} checks (${formatDuration(elapsedMs)})`;
}

function formatTtyRow(input: {
	readonly row: StepRowState;
	readonly currentNs: number;
	readonly spinnerIndex: number;
	readonly maxWidth: number;
	readonly useColor: boolean;
}): string {
	const glyph = rowGlyph(input.row.status, input.spinnerIndex);
	const detail = rowDetail(input.row, input.currentNs);
	const clamped = clampText(`${glyph} ${input.row.label}  ${detail}`, input.maxWidth);
	if (!input.useColor) return clamped;
	return `${colorForStatus(input.row.status)}${clamped}${ANSI_RESET}`;
}

function rowGlyph(status: StepStatus, spinnerIndex: number): string {
	if (status === "running") {
		return SPINNER_FRAMES[spinnerIndex] ?? "▸";
	}
	return statusGlyph(status);
}

function rowDetail(row: StepRowState, currentNs: number): string {
	if (row.status === "pending") return "pending";
	if (row.status === "skipped") return "skipped";
	if (row.status === "running") {
		const startNs = row.startedAtNs ?? currentNs;
		return formatDuration(nsToMs(currentNs - startNs));
	}
	return formatDuration(row.durationMs ?? 0);
}

function statusGlyph(status: Exclude<StepStatus, "running">): string {
	switch (status) {
		case "pending":
			return "·";
		case "passed":
			return "✓";
		case "failed":
			return "✗";
		case "cancelled":
			return "⊘";
		case "skipped":
			return "·";
		default:
			return status satisfies never;
	}
}

function formatDuration(ms: number): string {
	const clamped = Number.isFinite(ms) && ms > 0 ? ms : 0;
	const roundedMs = Math.round(clamped);
	if (roundedMs < 1000) {
		return `${roundedMs}ms`;
	}
	if (clamped < 60_000) {
		return `${(clamped / 1000).toFixed(2)}s`;
	}
	const totalSeconds = Math.floor(clamped / 1000);
	const mins = Math.floor(totalSeconds / 60);
	const secs = String(totalSeconds % 60).padStart(2, "0");
	return `${mins}m ${secs}s`;
}

function colorForStatus(status: StepStatus): string {
	switch (status) {
		case "passed":
			return ANSI_GREEN;
		case "failed":
			return ANSI_RED;
		case "cancelled":
			return ANSI_YELLOW;
		case "running":
			return ANSI_CYAN;
		case "pending":
		case "skipped":
			return ANSI_DIM;
		default:
			return status satisfies never;
	}
}

function clampText(text: string, maxWidth: number): string {
	if (text.length <= maxWidth) return text;
	if (maxWidth <= 3) return text.slice(0, maxWidth);
	return `${text.slice(0, maxWidth - 3)}...`;
}

function nsToMs(ns: number): number {
	return ns <= 0 ? 0 : ns / 1_000_000;
}
