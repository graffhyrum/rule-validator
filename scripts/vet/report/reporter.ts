import type { GateEvent, GateOutcome } from "../plan/gate-plan.ts";
import type { StepRowState } from "../step/step-result.ts";
import {
	readStepIdentity,
	readStepOutcomeU1,
	writeStepRowStateI1DurationMs,
	writeStepRowStateI1StartedAtNs,
	writeStepRowStateI1Status,
} from "../step/step-result-view.ts";
import {
	readGateEventU0,
	readGateEventU1I1,
	readGateEventU2I1,
	readGateEventU4,
} from "../plan/gate-event-view.ts";
import {
	readGateFailureBase,
	readGateOutcomeU0,
	readGateOutcomeU1I1,
	readGateOutcomeU3I1,
} from "../plan/gate-plan-view.ts";
import { formatKit, readReporter } from "./reporter-format.ts";
export { readReporter };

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
		const frame = formatKit.formatTtyFrame({
			rows,
			gateStartedAtNs,
			currentNs,
			spinnerIndex,
			maxWidth,
			useColor,
			renderedLineCount,
			finalSummary,
		});
		stream.write(frame[0]);
		renderedLineCount = frame[1];
	};

	const handleStart = (event: GateEvent) => {
		resolvedMode = resolveDisplayMode({
			requested: options.mode,
			stream,
			env,
			stepCount: readGateEventU0(event)[1].length,
		});
		gateStartedAtNs = nowNs();
		rows = readGateEventU0(event)[1].map((step) => ({ ...step, status: "pending" }));
		rowsById = new Map(rows.map((row) => [readStepIdentity(row)[0], row]));

		if (resolvedMode === "tty") {
			stream.write(CURSOR_HIDE);
			cursorHidden = true;
			renderTty();
			ticker = setInterval(() => {
				spinnerIndex = formatKit.nextSpinnerIndex(spinnerIndex);
				renderTty();
			}, tickIntervalMs);
			return;
		}

		if (resolvedMode === "stream") {
			stream.write(`vet: running ${readGateEventU0(event)[1].length} checks\n`);
		}
	};

	const handleFinished = (outcome: GateOutcome) => {
		stopTicker();

		if (!readGateOutcomeU0(outcome)[0] && readGateOutcomeU1I1(outcome)[0] === "invalid-plan") {
			restoreCursor();
			stream.write(`vet: invalid plan: ${readGateOutcomeU3I1(outcome)[0]}\n`);
			return;
		}

		const summaryLine = formatKit.formatSummaryLine(outcome, rows.length);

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

		if (!readGateOutcomeU0(outcome)[0]) {
			writeFailures(outcome, stream, stdout);
		}
	};

	return {
		onEvent: (event) => {
			if (disposed) return;

			const type = readGateEventU0(event)[0];
			switch (type) {
				case "gate:started":
					handleStart(event);
					return;

				case "step:started": {
					const row = rowsById.get(readStepIdentity(event)[0]);
					if (row !== undefined) {
						writeStepRowStateI1Status(row, "running");
						writeStepRowStateI1StartedAtNs(row, nowNs());
					}
					if (resolvedMode === "tty") {
						renderTty();
					} else if (resolvedMode === "stream" && readGateEventU1I1(event)[0] === "exclusive") {
						stream.write(`▸ ${readStepIdentity(event)[1]}...\n`);
					}
					return;
				}

				case "step:finished": {
					const row = rowsById.get(readStepIdentity(event)[0]);
					if (row !== undefined) {
						writeStepRowStateI1Status(row, readGateEventU2I1(event)[0]);
						writeStepRowStateI1DurationMs(row, readGateEventU2I1(event)[1]);
					}
					if (resolvedMode === "tty") {
						renderTty();
					} else if (resolvedMode === "stream") {
						stream.write(
							`${formatKit.statusGlyph(readGateEventU2I1(event)[0])} ${readStepIdentity(event)[1]} (${formatKit.formatDuration(readGateEventU2I1(event)[1])})\n`,
						);
					}
					return;
				}

				case "step:skipped": {
					const row = rowsById.get(readStepIdentity(event)[0]);
					if (row !== undefined) {
						writeStepRowStateI1Status(row, "skipped");
						writeStepRowStateI1DurationMs(row, 0);
					}
					if (resolvedMode === "tty") {
						renderTty();
					} else if (resolvedMode === "stream") {
						stream.write(
							`${formatKit.statusGlyph("skipped")} ${readStepIdentity(event)[1]} (skipped)\n`,
						);
					}
					return;
				}

				case "gate:finished":
					handleFinished(readGateEventU4(event)[0]);
					return;

				default: {
					const missed: never = type;
					return missed;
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
	if (readGateOutcomeU0(outcome)[0]) return;
	for (const failure of readGateFailureBase(outcome)[1]) {
		stream.write(
			`vet: step "${readStepIdentity(failure)[1]}" failed (exit ${readStepOutcomeU1(failure)[0]})\n`,
		);
		if (readStepOutcomeU1(failure)[1].length > 0) stdout.write(readStepOutcomeU1(failure)[1]);
		if (readStepOutcomeU1(failure)[2].length > 0) stream.write(readStepOutcomeU1(failure)[2]);
	}
}

function defaultNowNs(): number {
	return Bun.nanoseconds();
}
