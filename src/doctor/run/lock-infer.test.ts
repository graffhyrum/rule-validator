import { expect, test } from "bun:test";
import { readLockResult, type LockResult } from "./lock.ts";

test("holder type", () => {
	const lock = { ok: false, holder: "x" } satisfies LockResult;
	const holder: string | undefined = readLockResult(lock)[1];
	expect(holder?.startsWith("x")).toBe(true);
});
