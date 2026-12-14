import { expect, test } from "bun:test";
import type { StepOutcome } from "../step/step-result.ts";
import { validateStepGraph, type GateStep } from "./gate-plan.ts";

test("validateStepGraph rejects empty, duplicate, unknown, non-concurrent, and cyclic plans", () => {
  expect(validateStepGraph([])).toEqual({
    ok: false,
    error: "gate plan must contain at least one step",
  });

  expect(
    validateStepGraph([
      { kind: "concurrent", id: "", label: "empty", after: [], run: passStep },
    ]),
  ).toEqual({ ok: false, error: "step id must not be empty" });

  expect(
    validateStepGraph([
      {
        kind: "concurrent",
        id: "lint",
        label: "lint",
        after: [],
        run: passStep,
      },
      { kind: "exclusive", id: "lint", label: "dup", run: passStep },
    ]),
  ).toEqual({ ok: false, error: 'duplicate step id "lint"' });

  expect(
    validateStepGraph([
      {
        kind: "concurrent",
        id: "a",
        label: "a",
        after: ["a"],
        run: passStep,
      },
    ]),
  ).toEqual({ ok: false, error: 'step "a" cannot depend on itself' });

  const unknownDepSteps: readonly GateStep<string, string>[] = [
    {
      kind: "concurrent",
      id: "a",
      label: "a",
      after: ["missing"],
      run: passStep,
    },
  ];
  expect(validateStepGraph(unknownDepSteps)).toEqual({
    ok: false,
    error:
      'concurrent step "a" depends on unknown or non-concurrent step "missing"',
  });

  const exclusiveDepSteps: readonly GateStep<string, string>[] = [
    {
      kind: "concurrent",
      id: "a",
      label: "a",
      after: ["mutate"],
      run: passStep,
    },
    { kind: "exclusive", id: "mutate", label: "mutate", run: passStep },
  ];
  expect(validateStepGraph(exclusiveDepSteps)).toEqual({
    ok: false,
    error:
      'concurrent step "a" depends on unknown or non-concurrent step "mutate"',
  });

  expect(
    validateStepGraph([
      { kind: "concurrent", id: "a", label: "a", after: ["b"], run: passStep },
      { kind: "concurrent", id: "b", label: "b", after: ["a"], run: passStep },
    ]),
  ).toEqual({ ok: false, error: "cycle detected in step dependencies" });
});

async function passStep(): Promise<StepOutcome> {
  return { kind: "passed" };
}
