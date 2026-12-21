import assert from "node:assert/strict";
import test from "node:test";
import { defineSuite, IncompleteScanError, InvalidSuiteError, readSuite, runSuite, validateSuite } from "../dist/core.js";

const testCase = { id: "setup", name: "Setup", assert: { kind: "contains", path: "AGENTS.md", text: "npm test" } };
const suite = defineSuite({ version: 1, tests: [testCase] });

test("rejects unsupported or ambiguous suites before evaluating them", () => {
  for (const bad of [
    null, { ...suite, version: 2 }, { ...suite, script: "not supported" },
    { ...suite, tests: [testCase, testCase] }, { ...suite, tests: [] },
  ]) assert.throws(() => validateSuite(bad), InvalidSuiteError);
  for (const invalid of [
    ...["../outside", "docs/../../file", "/home/file", "C:\\file", ".git/config", "a//b"].map(path => ({ kind: "fileExists", path })),
    { kind: "signal", signal: "mcp.unknown" }, { kind: "score", category: "mcp", min: 101 },
    { kind: "contains", path: "guide.md", text: "" }, { ...testCase.assert, command: "unsupported" },
  ]) assert.throws(() => validateSuite({ version: 1, tests: [{ ...testCase, assert: invalid }] }), InvalidSuiteError);
});

test("a failed assertion is different from an incomplete scan", async () => {
  const snapshot = { files: [], read: async () => null };
  assert.equal((await runSuite(suite, snapshot)).passed, false);
  await assert.rejects(runSuite(suite, { ...snapshot, truncated: true }), IncompleteScanError);
  for (const size of [1, 131073]) {
    await assert.rejects(runSuite(suite, { ...snapshot, files: [{ path: "AGENTS.md", size }] }), IncompleteScanError);
  }
  await assert.rejects(readSuite({ ...snapshot, files: [{ path: "trace.json", size: 65537 }] }), IncompleteScanError);
});

test("bounded samples are stable across tree order; explicit reads never inflate scores", async () => {
  const files = [..."abcdef"].map(dir => ({ path: `${dir}/AGENTS.md`, size: 8 }));
  const read = async ({ path }) => path.startsWith("f") ? "npm test" : "Guide";
  const custom = defineSuite({ version: 1, tests: [
    { ...testCase, assert: { ...testCase.assert, path: "f/AGENTS.md" } },
    { id: "examples", name: "Examples", assert: { kind: "signal", signal: "instructions.examples" } },
  ] });
  const report = await runSuite(custom, { files, read });
  assert.deepEqual(report, await runSuite(custom, { files: files.reverse(), read }));
  assert.equal(report.inspected, 5);
  assert.equal(report.skipped, 1);
  assert.equal(report.metrics[2].score, 33);
  assert.equal(report.metrics[2].checks[0].path, "a/AGENTS.md");
  assert.deepEqual(report.results.map(item => item.passed), [true, false]);
});
