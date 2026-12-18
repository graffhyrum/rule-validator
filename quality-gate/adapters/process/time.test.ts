import { expect, test } from "bun:test";
import { elapsedMs, nsToMs } from "./time.ts";

test("nsToMs clamps zero, negative, and non-finite input to zero", () => {
	expect(nsToMs(0)).toBe(0);
	expect(nsToMs(-5)).toBe(0);
	expect(nsToMs(Number.NaN)).toBe(0);
	expect(nsToMs(1_000_000)).toBe(1);
});

test("elapsedMs uses an explicit end time", () => {
	expect(elapsedMs(1_000_000, 3_000_000)).toBe(2);
});

test("elapsedMs clamps a future start time to zero", () => {
	expect(elapsedMs(10, 5)).toBe(0);
});

test("elapsedMs defaults the end time to now", () => {
	expect(elapsedMs(Bun.nanoseconds())).toBeGreaterThanOrEqual(0);
});
