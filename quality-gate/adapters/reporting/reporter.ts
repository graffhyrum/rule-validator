import type { GateEvent, GateOutcome } from "../../policy/plan.ts";
import type { StepOutcome } from "../../policy/step/step-result.ts";
import { readStepIdentity } from "../../policy/step/step-result-view.ts";
import { readGateEvent } from "../../policy/event-view.ts";
import { readFailure, readGateOutcome } from "../../policy/plan-view.ts";
import {
	defaultNowNs,
	formatDuration,
	formatSummaryLine,
	formatTtyFrame,
	nextSpinnerIndex,
	statusGlyph,
	writeFailures,
} from "./format.ts";

type StepRowState = {
	id: string;
	label: string;
	kind: "concurrent" | "exclusive";
	status: "pending" | "running" | StepOutcome["kind"] | "skipped";
	startedAtNs?: number;
	durationMs?: number;
};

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

export function readReporter<T>(value: T) {
	const view = value as {
		readonly onEvent: T extends { onEvent?: infer V } ? V : never;
		readonly dispose: T extends { dispose?: infer V } ? V : never;
	};

	return [view.onEvent, view.dispose] as [typeof view.onEvent, typeof view.dispose];
}

const CURSOR_HIDE = "\x1b[?25l";
const CURSOR_SHOW = "\x1b[?25h";

export function createReporter(options: ReporterOptions = {}) {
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

		stream.write(frame[0]);

		renderedLineCount = frame[1];
	};

	const handleStart = (event: GateEvent) => {
		resolvedMode = resolveDisplayMode({
			requested: options.mode,
			stream,
			env,
			stepCount: readGateEvent(event).steps.length,
		});

		gateStartedAtNs = nowNs();

		rows = readGateEvent(event).steps.map((step) => ({ ...step, status: "pending" }));

		rowsById = new Map(rows.map((row) => [readStepIdentity(row).id, row]));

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
			stream.write(`vet: running ${readGateEvent(event).steps.length} checks\n`);
		}
	};

	const handleFinished = (outcome: GateOutcome) => {
		stopTicker();

		if (!readGateOutcome(outcome).ok && readFailure(outcome).reason === "invalid-plan") {
			restoreCursor();

			stream.write(`vet: invalid plan: ${readFailure(outcome).planError}\n`);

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

		if (!readGateOutcome(outcome).ok) {
			writeFailures(outcome, stream, stdout);
		}
	};

	return {
		onEvent: (event) => {
			if (disposed) return;

			const type = readGateEvent(event).type;

			switch (type) {
				case "gate:started":
					handleStart(event);

					return;

				case "step:started": {
					const row = rowsById.get(readStepIdentity(event).id);

					if (row !== undefined) {
						row.status = "running";

						row.startedAtNs = nowNs();
					}

					if (resolvedMode === "tty") {
						renderTty();
					} else if (resolvedMode === "stream" && readGateEvent(event).kind === "exclusive") {
						stream.write(`▸ ${readStepIdentity(event).label}...\n`);
					}

					return;
				}

				case "step:finished": {
					const row = rowsById.get(readStepIdentity(event).id);

					if (row !== undefined) {
						row.status = readGateEvent(event).status;

						row.durationMs = readGateEvent(event).durationMs;
					}

					if (resolvedMode === "tty") {
						renderTty();
					} else if (resolvedMode === "stream") {
						stream.write(
							`${statusGlyph(readGateEvent(event).status)} ${readStepIdentity(event).label} (${formatDuration(readGateEvent(event).durationMs)})\n`,
						);
					}

					return;
				}

				case "step:skipped": {
					const row = rowsById.get(readStepIdentity(event).id);

					if (row !== undefined) {
						row.status = "skipped";

						row.durationMs = 0;
					}

					if (resolvedMode === "tty") {
						renderTty();
					} else if (resolvedMode === "stream") {
						stream.write(`${statusGlyph("skipped")} ${readStepIdentity(event).label} (skipped)\n`);
					}

					return;
				}

				case "gate:finished":
					handleFinished(readGateEvent(event).outcome);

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
	} satisfies Reporter;
}

function resolveDisplayMode(input: {
	readonly requested?: ReporterMode | "auto";
	readonly stream: WritableTarget;
	readonly env: Readonly<Record<string, string | undefined>>;
	readonly stepCount: number;
}) {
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
