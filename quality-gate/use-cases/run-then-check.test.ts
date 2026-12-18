import { expect, test } from "bun:test";
import type { StepOutcome } from "../policy/step/step-result.ts";
import { runThenCheck } from "./run-then-check.ts";

const PASSED: StepOutcome = { kind: "passed" };
const FAILED: StepOutcome = { kind: "failed", exitCode: 1, stdout: "", stderr: "" };

test("runThenCheck skips check and exits once when run fails", async () => {
	const order: string[] = [];
	let exitCalls = 0;

	await runThenCheck({
		run: async () => {
			order.push("run");
			return FAILED;
		},
		check: async () => {
			order.push("check");
			return PASSED;
		},
		runLabel: "test: run",
		exit: () => {
			exitCalls += 1;
		},
	}).execute();

	expect(exitCalls).toBe(1);
	expect(order).toEqual(["run"]);
});

test("runThenCheck exits once when check fails after a passing run", async () => {
	let exitCalls = 0;

	await runThenCheck({
		run: async () => PASSED,
		check: async () => FAILED,
		runLabel: "test: run",
		checkLabel: "test: check",
		exit: () => {
			exitCalls += 1;
		},
	}).execute();

	expect(exitCalls).toBe(1);
});

test("runThenCheck never exits and runs check after run when both pass", async () => {
	const order: string[] = [];
	let exitCalls = 0;

	await runThenCheck({
		run: async () => {
			order.push("run");
			return PASSED;
		},
		check: async () => {
			order.push("check");
			return PASSED;
		},
		runLabel: "test: run",
		checkLabel: "test: check",
		exit: () => {
			exitCalls += 1;
		},
	}).execute();

	expect(exitCalls).toBe(0);
	expect(order).toEqual(["run", "check"]);
});
