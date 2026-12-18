import { type } from "arktype";
import { EXIT_CODES, signalExitCode, type InterruptSignal } from "../../policy/exit-status.ts";
import type { StepOutcome } from "../../policy/step/step-result.ts";
import {
	startStreamCapture,
	readStreamCapture,
	readStreamCaptureResultU0,
	readStreamCaptureResultU1,
} from "./stream-capture.ts";

export type CaptureOptions = {
	readonly env?: Readonly<Record<string, string | undefined>>;
	readonly signal?: AbortSignal;
	readonly interruptSignal?: InterruptSignal;
	readonly killTimeoutMs?: number | null;
};

export type CaptureResult =
	| {
			readonly kind: "exited";
			readonly exitCode: number;
			readonly stdout: string;
			readonly stderr: string;
			readonly durationMs: number;
	  }
	| {
			readonly kind: "aborted";
			readonly exitCode: number;
			readonly stdout: string;
			readonly stderr: string;
			readonly durationMs: number;
	  }
	| {
			readonly kind: "spawn-error";
			readonly exitCode: typeof EXIT_CODES.spawnError;
			readonly message: string;
			readonly durationMs: number;
	  };

const ABORT_DRAIN_TIMEOUT_MS = 250;
const DEFAULT_KILL_TIMEOUT_MS = 3000;
const EsrchError = type({ code: "'ESRCH'" });

export async function runCommandStep(argv: readonly string[], options: CaptureOptions = {}) {
	const result = await capture(argv, options);

	const outcome: StepOutcome = toStepOutcome(result);

	return outcome;
}

export async function capture(argv: readonly string[], options: CaptureOptions = {}) {
	const interruptSignal = options.interruptSignal ?? "SIGTERM";

	if (options.signal?.aborted) {
		return {
			kind: "aborted",
			exitCode: signalExitCode(interruptSignal),
			stdout: "",
			stderr: "",
			durationMs: 0,
		} satisfies CaptureResult;
	}

	const startNs = Bun.nanoseconds();
	let proc: ReturnType<typeof Bun.spawn>;

	try {
		proc = Bun.spawn([...argv], {
			stdout: "pipe",
			stderr: "pipe",
			detached: true,
			env: buildSpawnEnv(options.env),
		});
	} catch (err) {
		return {
			kind: "spawn-error",
			exitCode: EXIT_CODES.spawnError,
			message: err instanceof Error ? err.message : String(err),
			durationMs: elapsedMs(startNs),
		} satisfies CaptureResult;
	}

	const killTimeoutMs =
		options.killTimeoutMs === undefined ? DEFAULT_KILL_TIMEOUT_MS : options.killTimeoutMs;

	let wasAborted = false;
	let killTimer: ReturnType<typeof setTimeout> | undefined;
	const stdoutCapture = startStreamCapture(proc.stdout);
	const stderrCapture = startStreamCapture(proc.stderr);

	const onAbort = () => {
		wasAborted = true;

		signalProcessGroup(proc, interruptSignal);

		if (killTimeoutMs !== null) {
			killTimer = setTimeout(() => {
				signalProcessGroup(proc, "SIGKILL");
			}, killTimeoutMs);
		}
	};

	options.signal?.addEventListener("abort", onAbort, { once: true });

	const exitCode = await proc.exited;

	if (killTimer !== undefined) clearTimeout(killTimer);

	options.signal?.removeEventListener("abort", onAbort);

	// WARNING: Bounded post-exit drain prevents leaked grandchild FDs from hanging an aborted step.
	const drainTimeoutMs = wasAborted ? ABORT_DRAIN_TIMEOUT_MS : null;

	const [stdoutResult, stderrResult] = await Promise.all([
		readStreamCapture(stdoutCapture)[0](drainTimeoutMs),
		readStreamCapture(stderrCapture)[0](drainTimeoutMs),
	]);

	if (!wasAborted) {
		if (!readStreamCaptureResultU0(stdoutResult)[0])
			throw readStreamCaptureResultU1(stdoutResult)[0];

		if (!readStreamCaptureResultU0(stderrResult)[0])
			throw readStreamCaptureResultU1(stderrResult)[0];
	}

	const stdout = readStreamCaptureResultU0(stdoutResult)[1];
	const stderr = readStreamCaptureResultU0(stderrResult)[1];
	const durationMs = elapsedMs(startNs);

	if (wasAborted) {
		return {
			kind: "aborted",
			exitCode,
			stdout,
			stderr,
			durationMs,
		} satisfies CaptureResult;
	}

	return {
		kind: "exited",
		exitCode,
		stdout,
		stderr,
		durationMs,
	} satisfies CaptureResult;
}

function toStepOutcome(result: CaptureResult) {
	switch (result.kind) {
		case "aborted":
			return {
				kind: "cancelled",
				stdout: result.stdout,
				stderr: result.stderr,
			} satisfies StepOutcome;
		case "spawn-error":
			return {
				kind: "failed",
				exitCode: result.exitCode,
				stdout: "",
				stderr: `${result.message}\n`,
			} satisfies StepOutcome;
		case "exited":
			return (
				result.exitCode === 0
					? { kind: "passed" }
					: {
							kind: "failed",
							exitCode: result.exitCode,
							stdout: result.stdout,
							stderr: result.stderr,
						}
			) satisfies StepOutcome;
		default:
			return result satisfies never;
	}
}

function signalProcessGroup(
	proc: ReturnType<typeof Bun.spawn>,
	signal: InterruptSignal | "SIGKILL",
) {
	try {
		process.kill(-proc.pid, signal);
	} catch (groupErr) {
		if (EsrchError(groupErr) instanceof type.errors) throw groupErr;

		try {
			proc.kill(signal);
		} catch (procErr) {
			if (EsrchError(procErr) instanceof type.errors) throw procErr;
		}
	}
}

function buildSpawnEnv(overrides?: Readonly<Record<string, string | undefined>>) {
	const merged: Record<string, string | undefined> = {
		...process.env,
		...overrides,
	};

	if (overrides?.PATH === undefined) {
		const localBin = `${process.cwd()}/node_modules/.bin`;
		const currentPath = merged.PATH ?? "";

		if (!currentPath.split(":").includes(localBin)) {
			merged.PATH = currentPath.length > 0 ? `${localBin}:${currentPath}` : localBin;
		}
	}

	return merged;
}

function elapsedMs(startNs: number) {
	return (Bun.nanoseconds() - startNs) / 1_000_000;
}

export function readCaptureResultU0<T>(value: T) {
	const view = value as {
		readonly kind: T extends { kind?: infer V } ? V : never;
	};

	return [view.kind] as [typeof view.kind];
}

export function readCaptureResultU1<T>(value: T) {
	const view = value as {
		readonly exitCode: T extends { exitCode?: infer V } ? V : never;
		readonly stdout: T extends { stdout?: infer V } ? V : never;
	};

	return [view.exitCode, view.stdout] as [typeof view.exitCode, typeof view.stdout];
}
