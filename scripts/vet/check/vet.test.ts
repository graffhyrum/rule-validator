import { expect, test } from "bun:test";
import { capture, runCommandStep , readCaptureResultU0, readCaptureResultU1} from "../report/capture.ts";
import { checkCoverageThreshold } from "./coverage-gate.ts";
import { validateStepGraph } from "../plan/gate-plan.ts";
import { parseVetArgs, VET_STEPS } from "../../vet.ts";
import { readStepOutcomeU0, readStepOutcomeU1 } from "../step/step-result-view.ts";


test("parseVetArgs parses run, quiet, help, and rejects unknown flags", () => {
  expect(parseVetArgs([])).toEqual({ kind: "run", quiet: false });
  expect(parseVetArgs(["--quiet"])).toEqual({ kind: "run", quiet: true });
  expect(parseVetArgs(["-q"])).toEqual({ kind: "run", quiet: true });
  expect(parseVetArgs(["--help"])).toEqual({ kind: "help" });
  expect(parseVetArgs(["-h"])).toEqual({ kind: "help" });
  expect(parseVetArgs(["--quiet", "-h"])).toEqual({ kind: "help" });
  expect(parseVetArgs(["--bogus"])).toEqual({
    kind: "error",
    message: "unknown argument: --bogus",
  });
});

test("VET_STEPS defines a valid DAG with expected dependencies and exclusive mutate4ts tail", () => {
  expect(validateStepGraph(VET_STEPS)).toEqual({ ok: true });
  expect(VET_STEPS.map((step) => step.id)).toEqual([
    "fmt",
    "audit",
    "check",
    "lint",
    "test",
    "stepdown",
    "rule-validator",
    "crap4ts",
    "deslop-please-ts",
    "mutate4ts",
  ]);

  const byId = new Map(VET_STEPS.map((step) => [step.id, step]));
  const testStep = byId.get("test");
  const stepdown = byId.get("stepdown");
  const mutate4ts = byId.get("mutate4ts");

  expect(testStep?.kind).toBe("concurrent");
  if (testStep?.kind === "concurrent") {
    expect(testStep.after).toEqual(["lint"]);
  }
  expect(stepdown?.kind).toBe("concurrent");
  if (stepdown?.kind === "concurrent") {
    expect(stepdown.after).toEqual(["test"]);
  }
  expect(mutate4ts?.kind).toBe("exclusive");
});

test("capture returns pre-aborted result without spawning and spawn-error for missing binary", async () => {
  const controller = new AbortController();
  controller.abort();

  const aborted = await capture(["nonexistent-binary-should-not-spawn"], {
    signal: controller.signal,
    interruptSignal: "SIGINT",
  });
  expect(aborted).toEqual({
    kind: "aborted",
    exitCode: 130,
    stdout: "",
    stderr: "",
    durationMs: 0,
  });

  const spawnError = await runCommandStep([
    "definitely-nonexistent-command-xyz-999",
  ]);
  expect(readStepOutcomeU0(spawnError)[0]).toBe("failed");
  if (readStepOutcomeU0(spawnError)[0] === "failed") {
    expect(readStepOutcomeU1(spawnError)[0]).toBe(127);
    expect(readStepOutcomeU1(spawnError)[2].length).toBeGreaterThan(0);
  }
});

test("capture forwards custom interruptSignal without SIGKILL escalation when killTimeoutMs is null", async () => {
  const controller = new AbortController();
  const readyPath = `/tmp/vet-capture-ready-${Bun.randomUUIDv7()}.flag`;
  const script = [
    'process.on("SIGINT", async () => {',
    '  process.stdout.write("cleaning\\n");',
    "  await Bun.sleep(20);",
    '  process.stdout.write("restored\\n");',
    "  process.exit(0);",
    "});",
    `await Bun.write(${JSON.stringify(readyPath)}, "ready");`,
    "await Bun.sleep(5000);",
  ].join("\n");

  try {
    const resultPromise = capture(["bun", "-e", script], {
      signal: controller.signal,
      interruptSignal: "SIGINT",
      killTimeoutMs: null,
    });

    for (let i = 0; i < 200; i += 1) {
      if (await Bun.file(readyPath).exists()) break;
      await Bun.sleep(5);
    }
    controller.abort();
    const result = await resultPromise;

    expect(readCaptureResultU0(result)[0]).toBe("aborted");
    if (readCaptureResultU0(result)[0] === "aborted") {
      expect(readCaptureResultU1(result)[1]).toContain("restored");
      expect(readCaptureResultU1(result)[0]).toBe(0);
    }
  } finally {
    if (await Bun.file(readyPath).exists()) {
      await Bun.file(readyPath).delete();
    }
  }
});

test("checkCoverageThreshold returns cancelled when signal is already aborted", async () => {
  const controller = new AbortController();
  controller.abort();

  const outcome = await checkCoverageThreshold(controller.signal);
  expect(outcome).toEqual({ kind: "cancelled", stdout: "", stderr: "" });
});
