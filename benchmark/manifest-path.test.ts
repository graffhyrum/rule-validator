import { describe, expect, it } from "bun:test";
import { join } from "node:path";
import { manifestPath } from "./manifest-path.ts";

describe("manifestPath", () => {
	const root = join("/", "repo");

	it("resolves corpus-relative filenames against the root", () => {
		expect(manifestPath(root, "benchmark/corpus/unit-001.ts")).toBe(
			"benchmark/corpus/unit-001.ts",
		);
	});

	it("normalizes file URLs to root-relative POSIX paths", () => {
		expect(manifestPath(root, "file:///repo/benchmark/corpus/unit-001.ts")).toBe(
			"benchmark/corpus/unit-001.ts",
		);
	});

	it("keeps paths outside the root verbatim", () => {
		expect(manifestPath(root, "../outside.ts")).toBe("../outside.ts");
	});

	it("keeps in-root names beginning with two dots relative", () => {
		expect(manifestPath(root, "/repo/..fixtures/a.ts")).toBe("..fixtures/a.ts");
	});
});
