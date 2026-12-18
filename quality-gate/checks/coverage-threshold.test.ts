import { expect, test } from "bun:test";
import { evaluateCoverage } from "./coverage-gate.ts";

test("passes when all gated sources have full LCOV coverage", () => {
  const lcov = [
    lcovRecord("lint/plugin.ts", 1, 1, 4, 4),
    lcovRecord("lint/other.ts", 2, 2, 10, 10),
    lcovRecord("config.ts", 1, 1, 3, 3),
  ].join("\n");

  expect(
    evaluateCoverage(lcov, ["lint/plugin.ts", "lint/other.ts", "config.ts"]),
  ).toEqual([]);
});

test("a source file with no LCOV record fails the gate", () => {
  const lcov = lcovRecord("lint/plugin.ts", 1, 1, 4, 4);
  const failures = evaluateCoverage(lcov, ["lint/plugin.ts", "lint/unused.ts"]);
  expect(failures).toEqual(["lint/unused.ts: no coverage record"]);
});

test("an absolute LCOV path matches the repo source path", () => {
  const lcov = lcovRecord(`${process.cwd()}/lint/plugin.ts`, 1, 1, 4, 4);
  expect(evaluateCoverage(lcov, ["lint/plugin.ts"])).toEqual([]);
});

test("a relative ./ LCOV path matches the repo source path", () => {
  const lcov = lcovRecord("./lint/plugin.ts", 1, 1, 4, 4);
  expect(evaluateCoverage(lcov, ["lint/plugin.ts"])).toEqual([]);
});

test("an under-covered source fails and a fixture is not gated", () => {
  const lcov = lcovRecord("lint/other.ts", 2, 1, 4, 4);
  const failures = evaluateCoverage(lcov, [
    "lint/other.ts",
    "benchmark/corpus/sample.ts",
  ]);
  expect(failures).toEqual([
    "lint/other.ts: 50.0% functions (threshold 90%), 100.0% lines (threshold 60%)",
  ]);
});

test("excludes *.test.ts and fixtures from missing and threshold checks", () => {
  const lcov = [
    lcovRecord("lint/plugin.ts", 1, 1, 4, 4),
    lcovRecord("src/index.test.ts", 2, 0, 10, 0),
    lcovRecord("benchmark/corpus/sample.ts", 3, 0, 12, 0),
  ].join("\n");

  const failures = evaluateCoverage(lcov, [
    "lint/plugin.ts",
    "src/index.test.ts",
    "config.test.ts",
    "benchmark/corpus/sample.ts",
  ]);
  expect(failures).toEqual([]);
});

test("fails when function coverage is below threshold", () => {
  const lcov = lcovRecord("lint/plugin.ts", 2, 1, 4, 4);
  const failures = evaluateCoverage(lcov, ["lint/plugin.ts"]);
  expect(failures).toEqual([
    "lint/plugin.ts: 50.0% functions (threshold 90%), 100.0% lines (threshold 60%)",
  ]);
});

test("fails when line coverage is below threshold", () => {
  const lcov = lcovRecord("lint/plugin.ts", 2, 2, 4, 2);
  const failures = evaluateCoverage(lcov, ["lint/plugin.ts"]);
  expect(failures).toEqual([
    "lint/plugin.ts: 100.0% functions (threshold 90%), 50.0% lines (threshold 60%)",
  ]);
});

test("fails when no eligible source files exist", () => {
  const failures = evaluateCoverage("", [
    "benchmark/corpus/sample.ts",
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
