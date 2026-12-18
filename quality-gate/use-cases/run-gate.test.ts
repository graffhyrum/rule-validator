import { expect, test } from "bun:test";
import type { StepOutcome } from "../policy/step/step-result.ts";
import type { GateEvent, GateStep } from "../policy/plan.ts";
import { runGate } from "./run-gate.ts";
import { readStepIdentity, readStepOutcome, readStepReport } from "../policy/step/step-result-view.ts";
import { readGateEvent } from "../policy/event-view.ts";
import { readFailure, readGateOutcome } from "../policy/plan-view.ts";



test("runGate returns invalid-plan and emits gate:finished without running steps", async () => {
  const events: GateEvent[] = [];
  let ran = false;
  const steps: readonly GateStep<string, string>[] = [
    {
      kind: "concurrent",
      id: "a",
      label: "a",
      after: ["b"],
      run: async () => {
        ran = true;
        return { kind: "passed" };
      },
    },
    {
      kind: "concurrent",
      id: "b",
      label: "b",
      after: ["a"],
      run: passStep,
    },
  ];

  const outcome = await runGate(steps, {
    onEvent: (event) => events.push(event),
  });

  expect(ran).toBe(false);
  expect(readGateOutcome(outcome).ok).toBe(false);
  if (!readGateOutcome(outcome).ok) {
    expect(readFailure(outcome).reason).toBe("invalid-plan");
    if (readFailure(outcome).reason === "invalid-plan") {
      expect(readFailure(outcome).exitCode).toBe(2);
      expect(readFailure(outcome).planError).toBe("cycle detected in step dependencies");
    }
  }
  expect(events).toHaveLength(1);
  expect((() => { const _v = events[0]; return _v == null ? undefined : readGateEvent(_v).type; })()).toBe("gate:finished");
});

test("runGate parallelizes independent steps, unlocks dependents before slow siblings, and isolates exclusive step", async () => {
  const auditGate = createDeferred();
  const mutateStarted: string[] = [];
  const startedOrder: string[] = [];
  let activeCount = 0;
  let maxConcurrent = 0;

  const steps: readonly GateStep<
    "audit" | "test" | "coverage-threshold" | "crap4ts",
    "mutate4ts"
  >[] = [
    {
      kind: "concurrent",
      id: "audit",
      label: "audit",
      after: [],
      run: async () => {
        startedOrder.push("audit");
        activeCount += 1;
        maxConcurrent = Math.max(maxConcurrent, activeCount);
        await auditGate.promise;
        activeCount -= 1;
        return { kind: "passed" };
      },
    },
    {
      kind: "concurrent",
      id: "test",
      label: "test",
      after: [],
      run: async () => {
        startedOrder.push("test");
        activeCount += 1;
        maxConcurrent = Math.max(maxConcurrent, activeCount);
        await Bun.sleep(5);
        activeCount -= 1;
        return { kind: "passed" };
      },
    },
    {
      kind: "concurrent",
      id: "coverage-threshold",
      label: "coverage-threshold",
      after: ["test"],
      run: async () => {
        startedOrder.push("coverage-threshold");
        activeCount += 1;
        maxConcurrent = Math.max(maxConcurrent, activeCount);
        await Bun.sleep(5);
        activeCount -= 1;
        return { kind: "passed" };
      },
    },
    {
      kind: "concurrent",
      id: "crap4ts",
      label: "crap4ts",
      after: ["test"],
      run: async () => {
        startedOrder.push("crap4ts");
        activeCount += 1;
        maxConcurrent = Math.max(maxConcurrent, activeCount);
        await Bun.sleep(5);
        activeCount -= 1;
        return { kind: "passed" };
      },
    },
    {
      kind: "exclusive",
      id: "mutate4ts",
      label: "mutate4ts",
      run: async () => {
        mutateStarted.push(`active=${activeCount}`);
        startedOrder.push("mutate4ts");
        return { kind: "passed" };
      },
    },
  ];

  const gatePromise = runGate(steps);

  await waitUntil(() => startedOrder.includes("crap4ts"));
  expect(startedOrder).toContain("coverage-threshold");
  expect(startedOrder).not.toContain("mutate4ts");

  auditGate.resolve();
  const outcome = await gatePromise;

  expect(readGateOutcome(outcome).ok).toBe(true);
  expect(maxConcurrent).toBeGreaterThanOrEqual(2);
  expect(mutateStarted).toEqual(["active=0"]);
  expect(readGateOutcome(outcome).steps.map((s) => readStepIdentity(s).id)).toEqual([
    "audit",
    "test",
    "coverage-threshold",
    "crap4ts",
    "mutate4ts",
  ]);
});

test("runGate fail-fast aborts sibling concurrent steps, skips dependents and exclusive steps, and awaits settled cleanup", async () => {
  let siblingAborted = false;
  let siblingCleanupFinished = false;
  let exclusiveRan = false;

  const steps: readonly GateStep<"lint" | "test" | "crap4ts", "mutate4ts">[] = [
    {
      kind: "concurrent",
      id: "lint",
      label: "lint",
      after: [],
      run: async () => ({
        kind: "failed",
        exitCode: 3,
        stdout: "lint out\n",
        stderr: "lint err\n",
      }),
    },
    {
      kind: "concurrent",
      id: "test",
      label: "test",
      after: [],
      run: (signal) =>
        new Promise<StepOutcome>((resolve) => {
          signal.addEventListener(
            "abort",
            async () => {
              siblingAborted = true;
              await Bun.sleep(10);
              siblingCleanupFinished = true;
              resolve({ kind: "cancelled", stdout: "", stderr: "" });
            },
            { once: true },
          );
        }),
    },
    {
      kind: "concurrent",
      id: "crap4ts",
      label: "crap4ts",
      after: ["test"],
      run: passStep,
    },
    {
      kind: "exclusive",
      id: "mutate4ts",
      label: "mutate4ts",
      run: async () => {
        exclusiveRan = true;
        return { kind: "passed" };
      },
    },
  ];

  const outcome = await runGate(steps);

  expect(siblingAborted).toBe(true);
  expect(siblingCleanupFinished).toBe(true);
  expect(exclusiveRan).toBe(false);
  expect(readGateOutcome(outcome).ok).toBe(false);
  if (!readGateOutcome(outcome).ok) {
    expect(readFailure(outcome).reason).toBe("step-failed");
    expect(readFailure(outcome).exitCode).toBe(3);
    expect(readFailure(outcome).failures).toEqual([
      {
        id: "lint",
        label: "lint",
        exitCode: 3,
        stdout: "lint out\n",
        stderr: "lint err\n",
      },
    ]);
  }
  expect(readGateOutcome(outcome).steps.map((s) => [readStepIdentity(s).id, readStepReport(s).status])).toEqual([
    ["lint", "failed"],
    ["test", "cancelled"],
    ["crap4ts", "skipped"],
    ["mutate4ts", "skipped"],
  ]);
});

test("runGate handles pre-aborted signal without starting any steps", async () => {
  const controller = new AbortController();
  controller.abort();
  let started = false;

  const steps: readonly GateStep<"lint", "mutate4ts">[] = [
    {
      kind: "concurrent",
      id: "lint",
      label: "lint",
      after: [],
      run: async () => {
        started = true;
        return { kind: "passed" };
      },
    },
    {
      kind: "exclusive",
      id: "mutate4ts",
      label: "mutate4ts",
      run: async () => {
        started = true;
        return { kind: "passed" };
      },
    },
  ];

  const outcome = await runGate(steps, { signal: controller.signal });

  expect(started).toBe(false);
  expect(readGateOutcome(outcome).ok).toBe(false);
  if (!readGateOutcome(outcome).ok) {
    expect(readFailure(outcome).reason).toBe("aborted");
    expect(readFailure(outcome).exitCode).toBe(130);
  }
  expect(readGateOutcome(outcome).steps.map((s) => readStepReport(s).status)).toEqual(["skipped", "skipped"]);
});

test("runGate awaits exclusive step restore completion on abort before returning", async () => {
  const controller = new AbortController();
  let restored = false;
  let secondExclusiveRan = false;

  const steps: readonly GateStep<"lint", "mutate4ts" | "after-mutate">[] = [
    { kind: "concurrent", id: "lint", label: "lint", after: [], run: passStep },
    {
      kind: "exclusive",
      id: "mutate4ts",
      label: "mutate4ts",
      run: (signal) =>
        new Promise<StepOutcome>((resolve) => {
          signal.addEventListener(
            "abort",
            async () => {
              await Bun.sleep(15);
              restored = true;
              resolve({ kind: "cancelled", stdout: "", stderr: "" });
            },
            { once: true },
          );
          controller.abort();
        }),
    },
    {
      kind: "exclusive",
      id: "after-mutate",
      label: "after-mutate",
      run: async () => {
        secondExclusiveRan = true;
        return { kind: "passed" };
      },
    },
  ];

  const outcome = await runGate(steps, { signal: controller.signal });

  expect(restored).toBe(true);
  expect(secondExclusiveRan).toBe(false);
  expect(readGateOutcome(outcome).ok).toBe(false);
  if (!readGateOutcome(outcome).ok) {
    expect(readFailure(outcome).reason).toBe("aborted");
  }
  expect(readGateOutcome(outcome).steps.map((s) => [readStepIdentity(s).id, readStepReport(s).status])).toEqual([
    ["lint", "passed"],
    ["mutate4ts", "cancelled"],
    ["after-mutate", "skipped"],
  ]);
});

test("runGate converts unexpected step rejection into failed step outcome", async () => {
  const steps: readonly GateStep<"boom", never>[] = [
    {
      kind: "concurrent",
      id: "boom",
      label: "boom",
      after: [],
      run: async () => {
        throw new Error("unexpected boom");
      },
    },
  ];

  const outcome = await runGate(steps);
  expect(readGateOutcome(outcome).ok).toBe(false);
  if (!readGateOutcome(outcome).ok) {
    expect(readFailure(outcome).reason).toBe("step-failed");
    expect((() => { const _v = readFailure(outcome).failures[0]; return _v == null ? undefined : readStepOutcome(_v).stderr; })()).toContain("unexpected boom");
  }
});

async function passStep(): Promise<StepOutcome> {
  return { kind: "passed" };
}

function createDeferred(): {
  readonly promise: Promise<void>;
  readonly resolve: () => void;
} {
  let resolveFn = () => {};
  const promise = new Promise<void>((resolve) => {
    resolveFn = resolve;
  });
  return { promise, resolve: resolveFn };
}

async function waitUntil(predicate: () => boolean): Promise<void> {
  for (let i = 0; i < 100; i += 1) {
    if (predicate()) return;
    await Bun.sleep(2);
  }
}
