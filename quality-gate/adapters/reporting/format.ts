import type { GateOutcome } from "../../policy/plan.ts";
import {
	readGateFailureBase,
	readGateOutcomeU0,
	readGateOutcomeU1I1,
} from "../../policy/plan-view.ts";
import { ANSI_CYAN, ANSI_DIM, ANSI_GREEN, ANSI_RED, ANSI_RESET, ANSI_YELLOW } from "./ansi.ts";

import type { StepOutcome } from "../../policy/step/step-result.ts";
import {
	readStepIdentity,
	readStepOutcomeU1,
	readStepReportI1,
	readStepRowStateI1,
} from "../../policy/step/step-result-view.ts";

const SPINNER_FRAMES = ["⠋", "⠙", "⠹", "⠸", "⠼", "⠴", "⠦", "⠧", "⠇", "⠏"];

type StepStatus = "pending" | "running" | StepOutcome["kind"] | "skipped";

export type StepRowState = {
	readonly id: string;
	readonly label: string;
	readonly kind: "concurrent" | "exclusive";
	status: StepStatus;
	startedAtNs?: number;
	durationMs?: number;
};

export const formatKit = {
	formatSummaryLine(outcome: GateOutcome, stepCount: number) {
		return formatSummaryLine(outcome, stepCount);
	},
	nextSpinnerIndex(current: number) {
		return nextSpinnerIndex(current);
	},
	formatLiveHeader(rows: readonly StepRowState[], elapsedMs: number) {
		return formatLiveHeader(rows, elapsedMs);
	},
	formatTtyRow(input: {
		readonly row: StepRowState;
		readonly currentNs: number;
		readonly spinnerIndex: number;
		readonly maxWidth: number;
		readonly useColor: boolean;
	}) {
		return formatTtyRow(input);
	},
	statusGlyph(status: Exclude<StepStatus, "running">) {
		return statusGlyph(status);
	},
	formatDuration(ms: number) {
		return formatDuration(ms);
	},
	clampText(text: string, maxWidth: number) {
		return clampText(text, maxWidth);
	},
	nsToMs(ns: number) {
		return nsToMs(ns);
	},
	formatTtyFrame(input: {
		readonly rows: readonly StepRowState[];
		readonly gateStartedAtNs: number;
		readonly currentNs: number;
		readonly spinnerIndex: number;
		readonly maxWidth: number;
		readonly useColor: boolean;
		readonly renderedLineCount: number;
		readonly finalSummary?: string;
	}) {
		return formatTtyFrame(input);
	},
};

function formatTtyFrame(input: {
	readonly rows: readonly StepRowState[];
	readonly gateStartedAtNs: number;
	readonly currentNs: number;
	readonly spinnerIndex: number;
	readonly maxWidth: number;
	readonly useColor: boolean;
	readonly renderedLineCount: number;
	readonly finalSummary?: string;
}) {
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

	return [`${moveUp}${body}`, lines.length] satisfies readonly [output: string, lineCount: number];
}

function formatSummaryLine(outcome: GateOutcome, stepCount: number) {
	let passedCount = 0;

	for (const step of readGateOutcomeU0(outcome)[3]) {
		if (readStepReportI1(step)[0] === "passed") passedCount += 1;
	}

	const totalCount =
		readGateOutcomeU0(outcome)[3].length > 0 ? readGateOutcomeU0(outcome)[3].length : stepCount;

	const duration = formatDuration(readGateOutcomeU0(outcome)[2]);

	if (readGateOutcomeU0(outcome)[0]) {
		return `vet: ${passedCount}/${totalCount} checks passed (${duration})`;
	}

	if (readGateOutcomeU1I1(outcome)[0] === "aborted") {
		return `vet: aborted (${passedCount}/${totalCount} passed, ${duration})`;
	}

	return `vet: ${readGateFailureBase(outcome)[1].length} failed, ${passedCount}/${totalCount} passed (${duration})`;
}

function nextSpinnerIndex(current: number) {
	return (current + 1) % SPINNER_FRAMES.length;
}

function formatLiveHeader(rows: readonly StepRowState[], elapsedMs: number) {
	let doneCount = 0;

	for (const row of rows) {
		if (readStepRowStateI1(row)[0] !== "pending" && readStepRowStateI1(row)[0] !== "running") {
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
}) {
	const glyph = rowGlyph(readStepRowStateI1(input.row)[0], input.spinnerIndex);
	const detail = rowDetail(input.row, input.currentNs);

	const clamped = clampText(
		`${glyph} ${readStepIdentity(input.row)[1]}  ${detail}`,
		input.maxWidth,
	);

	if (!input.useColor) return clamped;

	return `${colorForStatus(readStepRowStateI1(input.row)[0])}${clamped}${ANSI_RESET}`;
}

function rowGlyph(status: StepStatus, spinnerIndex: number) {
	if (status === "running") {
		return SPINNER_FRAMES[spinnerIndex] ?? "▸";
	}

	return statusGlyph(status);
}

function rowDetail(row: StepRowState, currentNs: number) {
	if (readStepRowStateI1(row)[0] === "pending") return "pending";

	if (readStepRowStateI1(row)[0] === "skipped") return "skipped";

	if (readStepRowStateI1(row)[0] === "running") {
		const startNs = readStepRowStateI1(row)[1] ?? currentNs;

		return formatDuration(nsToMs(currentNs - startNs));
	}

	return formatDuration(readStepRowStateI1(row)[2] ?? 0);
}

function statusGlyph(status: Exclude<StepStatus, "running">) {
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

function formatDuration(ms: number) {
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

function colorForStatus(status: StepStatus) {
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

function clampText(text: string, maxWidth: number) {
	if (text.length <= maxWidth) return text;

	if (maxWidth <= 3) return text.slice(0, maxWidth);

	return `${text.slice(0, maxWidth - 3)}...`;
}

function nsToMs(ns: number) {
	return ns <= 0 ? 0 : ns / 1_000_000;
}

export function readReporter<T>(value: T) {
	const view = value as {
		readonly onEvent: T extends { onEvent?: infer V } ? V : never;
		readonly dispose: T extends { dispose?: infer V } ? V : never;
	};

	return [view.onEvent, view.dispose] as [typeof view.onEvent, typeof view.dispose];
}

export function writeFailures(
	outcome: GateOutcome,
	stream: { readonly write: (chunk: string) => unknown },
	stdout: { readonly write: (chunk: string) => unknown },
) {
	if (readGateOutcomeU0(outcome)[0]) return;

	for (const failure of readGateFailureBase(outcome)[1]) {
		stream.write(
			`vet: step "${readStepIdentity(failure)[1]}" failed (exit ${readStepOutcomeU1(failure)[0]})\n`,
		);

		if (readStepOutcomeU1(failure)[1].length > 0) stdout.write(readStepOutcomeU1(failure)[1]);

		if (readStepOutcomeU1(failure)[2].length > 0) stream.write(readStepOutcomeU1(failure)[2]);
	}
}

export function defaultNowNs() {
	return Bun.nanoseconds();
}
