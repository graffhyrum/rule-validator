import { expect, test } from "bun:test";
import { evaluateCoverage } from "./coverage-gate.ts";

test("passes when all gated sources have full LCOV coverage", () => {
  const lcov = [
    lcovRecord("lint/plugin.mjs", 1, 1, 4, 4),
    lcovRecord("lint/other.mjs", 2, 2, 10, 10),
    lcovRecord("config.ts", 1, 1, 3, 3),
  ].join("\n");

  expect(
    evaluateCoverage(lcov, ["lint/plugin.mjs", "lint/other.mjs", "config.ts"]),
  ).toEqual([]);
});

test("a source file with no LCOV record fails the gate", () => {
  const lcov = lcovRecord("lint/plugin.mjs", 1, 1, 4, 4);
  const failures = evaluateCoverage(lcov, ["lint/plugin.mjs", "lint/unused.mjs"]);
  expect(failures).toEqual(["lint/unused.mjs: no coverage record"]);
});

test("an absolute LCOV path matches the repo source path", () => {
  const lcov = lcovRecord(`${process.cwd()}/lint/plugin.mjs`, 1, 1, 4, 4);
  expect(evaluateCoverage(lcov, ["lint/plugin.mjs"])).toEqual([]);
});

test("a relative ./ LCOV path matches the repo source path", () => {
  const lcov = lcovRecord("./lint/plugin.mjs", 1, 1, 4, 4);
  expect(evaluateCoverage(lcov, ["lint/plugin.mjs"])).toEqual([]);
});

test("an under-covered source fails and a fixture is not gated", () => {
  const lcov = lcovRecord("lint/other.mjs", 2, 1, 4, 4);
  const failures = evaluateCoverage(lcov, [
    "lint/other.mjs",
    "src/rules/__fixtures__/sample.ts",
  ]);
  expect(failures).toEqual([
    "lint/other.mjs: 50.0% functions (threshold 90%), 100.0% lines (threshold 60%)",
  ]);
});

test("excludes *.test.ts and fixtures from missing and threshold checks", () => {
  const lcov = [
    lcovRecord("lint/plugin.mjs", 1, 1, 4, 4),
    lcovRecord("src/index.test.ts", 2, 0, 10, 0),
    lcovRecord("src/rules/__fixtures__/sample.ts", 3, 0, 12, 0),
  ].join("\n");

  const failures = evaluateCoverage(lcov, [
    "lint/plugin.mjs",
    "src/index.test.ts",
    "config.test.ts",
    "src/rules/__fixtures__/sample.ts",
  ]);
  expect(failures).toEqual([]);
});

test("fails when function coverage is below threshold", () => {
  const lcov = lcovRecord("lint/plugin.mjs", 2, 1, 4, 4);
  const failures = evaluateCoverage(lcov, ["lint/plugin.mjs"]);
  expect(failures).toEqual([
    "lint/plugin.mjs: 50.0% functions (threshold 90%), 100.0% lines (threshold 60%)",
  ]);
});

test("fails when line coverage is below threshold", () => {
  const lcov = lcovRecord("lint/plugin.mjs", 2, 2, 4, 2);
  const failures = evaluateCoverage(lcov, ["lint/plugin.mjs"]);
  expect(failures).toEqual([
    "lint/plugin.mjs: 100.0% functions (threshold 90%), 50.0% lines (threshold 60%)",
  ]);
});

test("fails when no eligible source files exist", () => {
  const failures = evaluateCoverage("", [
    "src/rules/__fixtures__/sample.ts",
    "src/index.test.ts",
  ]);
  expect(failures).toEqual(["no eligible source files"]);
});

function lcovRecord(
  path: string,
  functionsFound: number,
  functionsHit: number,
  linesFound: number,
  linesHit: number,
): string {
  return [
    "TN:",
    `SF:${path}`,
    `FNF:${functionsFound}`,
    `FNH:${functionsHit}`,
    `LF:${linesFound}`,
    `LH:${linesHit}`,
    "end_of_record",
  ].join("\n");
}
