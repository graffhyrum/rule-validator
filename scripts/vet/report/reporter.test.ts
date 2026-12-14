import { expect, test } from "bun:test";
import type { GateEvent, GateOutcome } from "../plan/gate-plan.ts";
import { createReporter, type WritableTarget , readReporter} from "./reporter.ts";
test("reporter chooses stream or TTY output from terminal and environment details", () => {
  expect(
    captureStartedReporterOutput({ isTTY: false, rows: 40 }, {}),
  ).toContain("vet: running 10 checks\n");
  expect(
    captureStartedReporterOutput({ isTTY: true, rows: 40 }, { CI: "true" }),
  ).toContain("vet: running 10 checks\n");
  expect(
    captureStartedReporterOutput({ isTTY: true, rows: 40 }, { TERM: "dumb" }),
  ).toContain("vet: running 10 checks\n");
  expect(captureStartedReporterOutput({ isTTY: true, rows: 12 }, {})).toContain(
    "vet: running 10 checks\n",
  );
  expect(captureStartedReporterOutput({ isTTY: true, rows: 13 }, {})).toContain(
    "\x1b[?25l",
  );
});
test("quiet reporter emits nothing on pass and splits stdout and stderr on failure", () => {
  const errSink = createMemoryStream();
  const outSink = createMemoryStream();
  const reporter = createReporter({
    mode: "quiet",
    stream: errSink.stream,
    stdout: outSink.stream,
  });
  readReporter(reporter)[0]({
    type: "gate:started",
    steps: [{ id: "lint", label: "lint", kind: "concurrent" }],
  });
  readReporter(reporter)[0]({
    type: "step:started",
    id: "lint",
    label: "lint",
    kind: "concurrent",
  });
  readReporter(reporter)[0]({
    type: "step:finished",
    id: "lint",
    label: "lint",
    status: "passed",
    durationMs: 25,
  });
  readReporter(reporter)[0]({
    type: "gate:finished",
    outcome: {
      ok: true,
      exitCode: 0,
      totalDurationMs: 25,
      steps: [{ id: "lint", label: "lint", status: "passed", durationMs: 25 }],
    },
  });
  readReporter(reporter)[1]();
  expect(errSink.text()).toBe("");
  expect(outSink.text()).toBe("");
  const failErr = createMemoryStream();
  const failOut = createMemoryStream();
  const failReporter = createReporter({
    mode: "quiet",
    stream: failErr.stream,
    stdout: failOut.stream,
  });
  readReporter(failReporter)[0]({
    type: "gate:started",
    steps: [{ id: "lint", label: "lint", kind: "concurrent" }],
  });
  readReporter(failReporter)[0]({
    type: "gate:finished",
    outcome: failedOutcome(),
  });
  readReporter(failReporter)[1]();
  expect(failErr.text()).toBe(
    'vet: step "lint" failed (exit 1)\nlint error detail\n',
  );
  expect(failOut.text()).toBe("lint stdout detail\n");
});
test("quiet reporter prints planError on invalid-plan", () => {
  const errSink = createMemoryStream();
  const reporter = createReporter({ mode: "quiet", stream: errSink.stream });
  readReporter(reporter)[0]({
    type: "gate:finished",
    outcome: {
      ok: false,
      reason: "invalid-plan",
      exitCode: 2,
      totalDurationMs: 0,
      steps: [],
      failures: [],
      planError: "cycle detected in step dependencies",
    },
  });
  readReporter(reporter)[1]();
  expect(errSink.text()).toBe(
    "vet: invalid plan: cycle detected in step dependencies\n",
  );
});
test("stream reporter emits clean append-only lines without ANSI escapes", () => {
  const errSink = createMemoryStream({ isTTY: false });
  const outSink = createMemoryStream();
  const reporter = createReporter({
    mode: "auto",
    stream: errSink.stream,
    stdout: outSink.stream,
  });
  readReporter(reporter)[0]({
    type: "gate:started",
    steps: [
      { id: "lint", label: "lint", kind: "concurrent" },
      { id: "mutate4ts", label: "mutate4ts", kind: "exclusive" },
    ],
  });
  readReporter(reporter)[0]({
    type: "step:started",
    id: "lint",
    label: "lint",
    kind: "concurrent",
  });
  readReporter(reporter)[0]({
    type: "step:finished",
    id: "lint",
    label: "lint",
    status: "passed",
    durationMs: 42,
  });
  readReporter(reporter)[0]({
    type: "step:started",
    id: "mutate4ts",
    label: "mutate4ts",
    kind: "exclusive",
  });
  readReporter(reporter)[0]({
    type: "step:finished",
    id: "mutate4ts",
    label: "mutate4ts",
    status: "passed",
    durationMs: 1240,
  });
  readReporter(reporter)[0]({
    type: "gate:finished",
    outcome: {
      ok: true,
      exitCode: 0,
      totalDurationMs: 1282,
      steps: [
        { id: "lint", label: "lint", status: "passed", durationMs: 42 },
        {
          id: "mutate4ts",
          label: "mutate4ts",
          status: "passed",
          durationMs: 1240,
        },
      ],
    },
  });
  readReporter(reporter)[1]();
  const output = errSink.text();
  expect(output).not.toContain("\x1b[");
  expect(output).toBe(
    [
      "vet: running 2 checks",
      "✓ lint (42ms)",
      "▸ mutate4ts...",
      "✓ mutate4ts (1.24s)",
      "vet: 2/2 checks passed (1.28s)",
      "",
    ].join("\n"),
  );
});
test("tty reporter hides cursor, clamps narrow columns, respects NO_COLOR, ticks, and restores cursor on dispose", async () => {
  let fakeNowNs = 1000000000;
  const errSink = createMemoryStream({
    isTTY: true,
    columns: 22,
    rows: 20,
  });
  const outSink = createMemoryStream();
  const reporter = createReporter({
    mode: "auto",
    stream: errSink.stream,
    stdout: outSink.stream,
    env: { NO_COLOR: "1" },
    nowNs: () => fakeNowNs,
    tickIntervalMs: 5,
  });
  readReporter(reporter)[0]({
    type: "gate:started",
    steps: [
      {
        id: "long-step-name-exceeding-width",
        label: "long-step-name-exceeding-width",
        kind: "concurrent",
      },
    ],
  });
  readReporter(reporter)[0]({
    type: "step:started",
    id: "long-step-name-exceeding-width",
    label: "long-step-name-exceeding-width",
    kind: "concurrent",
  });
  fakeNowNs += 50000000;
  await Bun.sleep(15);
  readReporter(reporter)[1]();
  readReporter(reporter)[1]();
  const output = errSink.text();
  expect(output.startsWith("\x1b[?25l")).toBe(true);
  expect(output.endsWith("\x1b[?25h")).toBe(true);
  expect(output).not.toContain("\x1b[32m");
  expect(output).not.toContain("\x1b[36m");
  expect(output).toContain("...");
});
test("tty reporter renders color when NO_COLOR is unset and flushes failure output after final frame", () => {
  const errSink = createMemoryStream({
    isTTY: true,
    columns: 80,
    rows: 20,
  });
  const outSink = createMemoryStream();
  const reporter = createReporter({
    mode: "auto",
    stream: errSink.stream,
    stdout: outSink.stream,
    env: {},
    tickIntervalMs: 1000,
  });
  readReporter(reporter)[0]({
    type: "gate:started",
    steps: [{ id: "lint", label: "lint", kind: "concurrent" }],
  });
  readReporter(reporter)[0]({
    type: "step:finished",
    id: "lint",
    label: "lint",
    status: "failed",
    durationMs: 10,
  });
  readReporter(reporter)[0]({
    type: "gate:finished",
    outcome: failedOutcome(),
  });
  readReporter(reporter)[1]();
  const output = errSink.text();
  expect(output).toContain("\x1b[31m");
  expect(output).toContain("\x1b[?25h");
  expect(output).toContain(
    'vet: step "lint" failed (exit 1)\nlint error detail',
  );
  expect(outSink.text()).toBe("lint stdout detail\n");
});
test("stream reporter formats duration summaries for boundary values", () => {
  for (const [totalDurationMs, expected] of [
    [-5, "0ms"],
    [Number.NaN, "0ms"],
    [42, "42ms"],
    [999.6, "1.00s"],
    [1240, "1.24s"],
    [65000, "1m 05s"],
  ] as const) {
    const output = captureSummaryOutput(
      { ok: true, exitCode: 0, totalDurationMs, steps: [] },
      [],
    );
    expect(output).toContain(`vet: 0/0 checks passed (${expected})`);
  }
});
test("stream reporter summarizes passed, failed, and aborted outcomes", () => {
  expect(
    captureSummaryOutput(
      {
        ok: true,
        exitCode: 0,
        totalDurationMs: 1282,
        steps: [
          { id: "fmt", label: "fmt", status: "passed", durationMs: 20 },
          { id: "lint", label: "lint", status: "passed", durationMs: 30 },
        ],
      },
      [
        { id: "fmt", label: "fmt", kind: "concurrent" },
        { id: "lint", label: "lint", kind: "concurrent" },
      ],
    ),
  ).toContain("vet: 2/2 checks passed (1.28s)");
  expect(
    captureSummaryOutput(failedOutcome(), [
      { id: "lint", label: "lint", kind: "concurrent" },
    ]),
  ).toContain("vet: 1 failed, 0/1 passed (10ms)");
  expect(
    captureSummaryOutput(
      {
        ok: false,
        reason: "aborted",
        exitCode: 130,
        totalDurationMs: 500,
        steps: [{ id: "fmt", label: "fmt", status: "passed", durationMs: 20 }],
        failures: [],
      },
      [
        { id: "fmt", label: "fmt", kind: "concurrent" },
        { id: "lint", label: "lint", kind: "concurrent" },
      ],
    ),
  ).toContain("vet: aborted (1/1 passed, 500ms)");
});
function captureSummaryOutput(
  outcome: GateOutcome,
  steps: Extract<
    GateEvent,
    {
      readonly type: "gate:started";
    }
  >["steps"],
): string {
  const errSink = createMemoryStream();
  const reporter = createReporter({ mode: "stream", stream: errSink.stream });
  readReporter(reporter)[0]({ type: "gate:started", steps });
  readReporter(reporter)[0]({ type: "gate:finished", outcome });
  readReporter(reporter)[1]();
  return errSink.text();
}
function captureStartedReporterOutput(
  props: Parameters<typeof createMemoryStream>[0],
  env: Readonly<Record<string, string | undefined>>,
): string {
  const errSink = createMemoryStream(props);
  const reporter = createReporter({
    mode: "auto",
    stream: errSink.stream,
    env,
  });
  readReporter(reporter)[0]({
    type: "gate:started",
    steps: Array.from({ length: 10 }, (_, index) => ({
      id: `step-${index}`,
      label: `step-${index}`,
      kind: "concurrent" as const,
    })),
  });
  readReporter(reporter)[1]();
  return errSink.text();
}
function createMemoryStream(
  props: {
    readonly isTTY?: boolean;
    readonly columns?: number;
    readonly rows?: number;
  } = {},
): {
  readonly stream: WritableTarget;
  readonly text: () => string;
} {
  const chunks: string[] = [];
  return {
    stream: {
      write: (chunk) => {
        chunks.push(chunk);
        return true;
      },
      isTTY: props.isTTY,
      columns: props.columns,
      rows: props.rows,
    },
    text: () => chunks.join(""),
  };
}
function failedOutcome(): GateOutcome {
  return {
    ok: false,
    reason: "step-failed",
    exitCode: 1,
    totalDurationMs: 10,
    steps: [{ id: "lint", label: "lint", status: "failed", durationMs: 10 }],
    failures: [
      {
        id: "lint",
        label: "lint",
        exitCode: 1,
        stdout: "lint stdout detail\n",
        stderr: "lint error detail\n",
      },
    ],
  };
}
