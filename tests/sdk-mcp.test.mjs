import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { promisify } from "node:util";
import { defineSuite, InvalidSuiteError, McpExecutionError, runSuite } from "agentexperience";
import { localMcp } from "agentexperience/mcp";
import { mcpFixture } from "./mcp-fixture.mjs";

const snapshot = { files: [], read: async () => null };
const live = (id, expect, query = "structured", tool = "product.find") => ({
  id, name: id, assert: { kind: "mcp", tool, arguments: { query }, expect },
});
const stock = live("stock", { path: ["products", "0", "inStock"], equals: true });

test("validates literal and structured assertions; no endpoint or credential belongs in a suite", () => {
  for (const extra of [
    { url: "https://example.test" }, { token: "secret" }, { arguments: [] }, { arguments: { q: "x".repeat(4096) } },
    { expect: { textContains: "" } }, { expect: { path: [], equals: true } },
    { expect: { path: ["x"], equals: [] } }, { expect: { path: ["x"], equals: true, textContains: "yes" } },
  ]) {
    assert.throws(() => defineSuite({ version: 1, tests: [{ ...stock, assert: { ...stock.assert, ...extra } }] }), InvalidSuiteError);
  }
  assert.throws(() => defineSuite({ version: 1, tests: Array.from({ length: 9 }, (_, n) => ({ ...stock, id: `${n}` })) }),
    InvalidSuiteError);
});

test("live calls are opt-in and all tools must be approved before the first call", async t => {
  const { endpoint, calls, methods } = await mcpFixture(t);
  const suite = defineSuite({ version: 1, tests: [stock, live("other", { textContains: "yes" }, "x", "catalog")] });
  await assert.rejects(runSuite(suite, snapshot), McpExecutionError);
  await assert.rejects(runSuite(suite, snapshot, localMcp({ ...endpoint, allowTools: ["product.find"] })), McpExecutionError);
  assert.deepEqual(methods, []);
  await assert.rejects(runSuite(suite, snapshot, localMcp({ ...endpoint, allowTools: ["product.find", "catalog"] })), McpExecutionError);
  assert.deepEqual(calls, []);
  assert.equal(methods.at(-1), "delete");
});

test("live assertions use actual typed results and never report raw responses or arguments", async t => {
  const { endpoint, calls } = await mcpFixture(t);
  const suite = defineSuite({ version: 1, tests: [
    stock,
    live("number", { path: ["products", "0", "count"], equals: 0 }),
    live("type", { path: ["products", "0", "count"], equals: "0" }),
    live("field", { path: ["products", "0", "missing"], equals: null }),
    live("text", { textContains: "fixture-result" }, "private-query"),
    live("failed", { textContains: "fixture-result" }, "missing"),
  ] });
  const report = await runSuite(suite, snapshot, localMcp({ ...endpoint, allowTools: ["product.find"] }));
  assert.equal(report.passed, false);
  assert.equal(calls.length, 6);
  assert.deepEqual(report.results.map(result => result.observed),
    ["matched", "matched", "mismatch", "missing", "matched", "tool-error"]);
  assert.doesNotMatch(JSON.stringify(report), /fixture-bearer|fixture-result|private-query|test-session/);
});

test("CLI does not infer consent from environment variables", async t => {
  const { endpoint, calls, methods } = await mcpFixture(t);
  const cwd = await mkdtemp(join(tmpdir(), "agentexperience-mcp-"));
  t.after(() => rm(cwd, { recursive: true, force: true }));
  await writeFile(join(cwd, "trace.json"), JSON.stringify({ version: 1, tests: [stock] }));
  const run = (...args) => promisify(execFile)(process.execPath, [
    join(import.meta.dirname, "../packages/sdk/bin/trace.js"), "test", "--json", ...args,
  ], { cwd, env: { ...process.env, TRACE_MCP_URL: endpoint.url, TRACE_MCP_TOKEN: endpoint.token } });
  await assert.rejects(run(), { code: 2 });
  assert.deepEqual(methods, []);
  const { stdout } = await run("--allow-tool", "product.find");
  assert.equal(JSON.parse(stdout).passed, true);
  assert.equal(calls.length, 1);
});
