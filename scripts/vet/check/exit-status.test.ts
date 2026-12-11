import { expect, test } from "bun:test";
import { EXIT_CODES, planStepExit, signalExitCode } from "./exit-status.ts";

test("signalExitCode maps SIGINT to 130 and SIGTERM to 143", () => {
  expect(signalExitCode("SIGINT")).toBe(130);
  expect(signalExitCode("SIGTERM")).toBe(143);
});

test("planStepExit keeps the caller's code and failure text", () => {
  expect(planStepExit({ kind: "passed" })).toEqual({
    code: 0,
    stdout: "",
    stderr: "",
  });
  expect(
    planStepExit(
      { kind: "failed", exitCode: 3, stdout: "out\n", stderr: "err\n" },
      "lint",
    ),
  ).toEqual({
    code: 3,
    header: "lint failed (exit 3)\n",
    stdout: "out\n",
    stderr: "err\n",
  });
  expect(
    planStepExit({ kind: "cancelled", stdout: "", stderr: "" }, "lint"),
  ).toEqual({
    code: 130,
    header: "lint failed (exit 130)\n",
    stdout: "",
    stderr: "",
  });
});

test("EXIT_CODES holds the shared exit decisions", () => {
  expect(EXIT_CODES).toEqual({
    ok: 0,
    invalidPlan: 2,
    unexpectedError: 1,
    aborted: 130,
    spawnError: 127,
  });
});
