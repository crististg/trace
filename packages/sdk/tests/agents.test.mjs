import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { InvalidSuiteError, loadReport, modelAgent, run, runSuite } from "../dist/index.js";

const prompt = {
  id: "onboarding", name: "Onboard a contributor",
  assert: { kind: "scenario", prompt: "private task", minScore: 75, judge: [
    { check: "Install", contains: "npm ci", weight: 3 },
    { check: "Test", contains: "private literal" },
  ] },
};
const guide = { id: "guide", name: "Guide", assert: { kind: "fileExists", path: "README.md" } };
const tool = { id: "tool", name: "Tool", assert: {
  kind: "mcp", tool: "lookup", arguments: {}, expect: { textContains: "done" },
} };

test("prompts require opt-in before live calls and never change TRACE readiness", async () => {
  const snapshot = { files: [], read: async () => null };
  const suite = { version: 1, tests: [tool, guide, prompt] };
  let calls = 0;
  const mcp = async () => { calls++; return ["matched"]; };
  const agent = async () => "npm ci";
  await assert.rejects(runSuite(suite, snapshot, mcp), InvalidSuiteError);
  await assert.rejects(runSuite(suite, snapshot, { agent, mcp, runs: 2 }), /runs/);
  await assert.rejects(runSuite({ ...suite, tests: [guide, { ...prompt, assert: { kind: "scenario" } }] },
    snapshot, { scenarios: ["guide"] }), /scenario/);
  const staticOnly = await runSuite(suite, snapshot, { scenarios: ["guide"] });
  assert.equal(calls, 0);
  const mixed = await runSuite(suite, snapshot, { agent, mcp, runs: 3 });
  assert.deepEqual(mixed.metrics, staticOnly.metrics);
  assert.equal(mixed.passed, false);
  assert.deepEqual(mixed.results[2].attempts, [75, 75, 75]);
  assert.equal(mixed.results[2].passed, true);
  assert.equal(calls, 1);
});

test("model adapter pins provider, rejects incomplete answers and never retries another model", async t => {
  const request = t.mock.method(globalThis, "fetch", async () => Response.json({
    choices: [{ finish_reason: "length", message: { content: "npm ci" } }],
  }));
  const agent = modelAgent({ provider: "groq", apiKey: "fixture-key" });
  await assert.rejects(runSuite({ version: 1, tests: [prompt] }, { files: [], read: async () => null }, { agent }),
    /Scenario agent failed/);
  assert.equal(request.mock.callCount(), 1);
  const [url, options] = request.mock.calls[0].arguments;
  assert.equal(url, "https://api.groq.com/openai/v1/chat/completions");
  assert.equal(options.redirect, "error");
  assert.equal(JSON.parse(options.body).max_completion_tokens, 2048);
  assert.doesNotMatch(options.body, /fixture-key|private literal/);
  request.mock.mockImplementation(async () => new Response("private provider details", { status: 429 }));
  await assert.rejects(runSuite({ version: 1, tests: [prompt] }, { files: [], read: async () => null }, { agent }),
    error => {
      assert.match(error.message, /onboarding \(attempt 1\).*rate limit/);
      assert.doesNotMatch(error.message, /private|fixture-key/);
      return true;
    });
});

test("named local suites keep the cloud manifest static and send only opted-in docs", async t => {
  const root = await mkdtemp(join(tmpdir(), "trace-prompts-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  const filename = "trace.prompts.json";
  await writeFile(join(root, filename), JSON.stringify({ version: 1, tests: [guide, prompt] }));
  await writeFile(join(root, "trace.json"), JSON.stringify({ version: 1, tests: [guide] }));
  await writeFile(join(root, "README.md"), "private docs");
  await writeFile(join(root, "AGENTS.md"), "unselected guide");
  assert.equal((await run({ root })).passed, true);
  assert.equal((await run({ root, suite: filename, agent: async () => "npm ci" })).passed, true);
  // Override fetch inside the CLI subprocess so no network request or real credential is involved.
  const fixture = join(root, "provider.mjs");
  await writeFile(fixture, `
    let calls = 0;
    globalThis.fetch = async (url, options) => {
      const body = JSON.parse(options.body);
      if (url !== "https://openrouter.ai/api/v1/chat/completions" ||
          body.model !== "openai/gpt-4.1-mini" || !body.max_tokens ||
          !options.body.includes("private task") || !options.body.includes("private docs") ||
          /unselected guide|private literal/.test(options.body)) throw Error("Unexpected request");
      const content = ["private answer", "npm ci", "npm ci private literal"][calls++];
      return Response.json({ choices: [{ finish_reason: "stop", message: { content } }] });
    };
  `);
  const cli = fileURLToPath(new URL("../dist/cli.js", import.meta.url));
  function invoke(status, command, ...args) {
    const result = spawnSync(process.execPath, ["--import", fixture, cli, command, "--suite", filename, "--json", ...args],
      { cwd: root, encoding: "utf8", env: { PATH: process.env.PATH, OPENROUTER_API_KEY: "fixture-key" } });
    assert.equal(result.status, status, result.stderr || result.stdout);
    assert.doesNotMatch(result.stderr + result.stdout, /private |fixture-key/);
    return JSON.parse(status === 2 ? result.stderr : result.stdout);
  }
  invoke(0, "validate");
  invoke(2, "run");
  invoke(2, "run", "--agent", "groq");
  invoke(2, "run", "--agent", "openrouter", "--context", "trace.json");
  invoke(2, "run", "--agent", "openrouter", "--context", "../README.md");
  invoke(0, "test", "--scenario", "guide", "--agent", "groq");
  await assert.rejects(loadReport(root), /No saved reports/);
  const saved = invoke(0, "run", "--agent", "openrouter", "--context", "README.md", "--runs", "3");
  assert.deepEqual(saved.results[1].attempts, [0, 75, 100]);
  assert.equal(saved.agent, "openrouter:openai/gpt-4.1-mini");
  assert.deepEqual(await loadReport(root), saved);
});
