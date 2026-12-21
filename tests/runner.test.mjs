// Agent runner: the browser loop against a local fixture site, and the Postgres queue.
// Run with: npm run test:runner (needs DATABASE_URL from .env.local and Playwright's Chromium).
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { createServer } from "node:http";
import { after, before, describe, test } from "node:test";

process.env.TRACE_RUNNER_ALLOW_PRIVATE = "1";
const { chromium } = await import("playwright");
const { runAgent } = await import("../runner/agent.ts");
const { parseSiteUrl } = await import("../src/server/site-url.ts");
const queue = await import("../src/server/agent-runs.ts");
const { database } = await import("../src/server/auth.ts");

const pages = {
  "/": `<h1>Shop</h1><a href="/pricing">Pricing</a>`,
  "/pricing": `<h1>Pricing</h1><label>Seats <input name="seats"></label><button onclick="document.querySelector('p').textContent='Total: $' + 12 * document.querySelector('input').value">Calculate</button><p></p>`,
};

let server;
let origin;
let browser;

before(async () => {
  server = createServer((req, res) => {
    const body = pages[new URL(req.url, "http://x").pathname];
    res.writeHead(body ? 200 : 404, { "content-type": "text/html" }).end(`<!doctype html><title>Fixture</title>${body ?? "Not found"}`);
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  origin = `http://127.0.0.1:${server.address().port}`;
  browser = await chromium.launch();
});

after(async () => {
  await browser?.close();
  server?.close();
  await database().end();
});

function scripted(decisions) {
  const seen = [];
  const decide = async (observation) => {
    seen.push(observation);
    const next = decisions.shift();
    assert.ok(next, "agent asked for more decisions than scripted");
    return { decision: { thought: "", role: null, name: null, text: null, success: null, ...next }, model: "scripted" };
  };
  return { decide, seen };
}

describe("agent loop", () => {
  test("navigates, fills, clicks and reports success", async () => {
    const { decide, seen } = scripted([
      { action: "click", role: "link", name: "Pricing" },
      { action: "fill", role: "textbox", name: "Seats", text: "3" },
      { action: "click", role: "button", name: "Calculate" },
      { action: "done", success: true, text: "Total: $36" },
    ]);
    const result = await runAgent(browser, "Find the price for 3 seats", `${origin}/`, decide);
    assert.equal(result.status, "passed");
    assert.equal(result.answer, "Total: $36");
    assert.deepEqual(result.steps.map((step) => step.result), ["ok", "ok", "ok", "Total: $36"]);
    assert.match(seen[0].page, /link "Pricing"/);
    assert.match(seen[3].page, /Total: \$36/);
    assert.equal(seen[3].url, `${origin}/pricing`);
  });

  test("a missing element is reported to the model, not thrown", async () => {
    const { decide, seen } = scripted([
      { action: "click", role: "button", name: "Checkout" },
      { action: "done", success: false, text: "No checkout button" },
    ]);
    const result = await runAgent(browser, "Check out", `${origin}/`, decide);
    assert.equal(result.status, "failed");
    assert.match(seen[1].history[0].result, /^failed: /);
  });

  test("goto rejects non-http URLs", async () => {
    const { decide, seen } = scripted([
      { action: "goto", text: "file:///etc/passwd" },
      { action: "done", success: false, text: "stopped" },
    ]);
    await runAgent(browser, "Read a file", `${origin}/`, decide);
    assert.match(seen[1].history[0].result, /^Rejected/);
  });
});

describe("site URL", () => {
  test("accepts public http(s) URLs and drops the fragment", () => {
    assert.equal(parseSiteUrl(" https://example.com/app#x "), "https://example.com/app");
    assert.equal(parseSiteUrl("ftp://example.com"), null);
    assert.equal(parseSiteUrl("https://user:pw@example.com"), null);
  });

  test("rejects private hosts unless the development flag is set", async () => {
    const { reachableHost } = await import("../src/server/site-url.ts");
    process.env.TRACE_RUNNER_ALLOW_PRIVATE = "";
    try {
      assert.equal(parseSiteUrl("http://127.0.0.1:3000/"), null);
      assert.equal(parseSiteUrl("http://localhost/"), null);
      assert.equal(parseSiteUrl("http://169.254.169.254/latest/meta-data"), null);
      assert.equal(await reachableHost("10.0.0.5"), false);
      assert.equal(await reachableHost("localhost"), false);
      assert.equal(await reachableHost("1.1.1.1"), true);
    } finally {
      process.env.TRACE_RUNNER_ALLOW_PRIVATE = "1";
    }
  });
});

describe("queue", () => {
  const userId = `runner-test-${randomUUID()}`;
  let projectId;
  let testId;

  before(async () => {
    const db = database();
    await db.query(
      `INSERT INTO "user" (id, name, email, "emailVerified", "createdAt", "updatedAt")
       VALUES ($1, 'Runner test', $2, false, now(), now())`, [userId, `${userId}@example.test`]);
    ({ rows: [{ id: projectId }] } = await db.query(
      `INSERT INTO project (user_id, github_repo_id, label, description, repo)
       VALUES ($1, $2, 'runner-test', '', 'example/runner-test') RETURNING id`,
      [userId, Math.floor(Math.random() * 1e12)]));
    ({ rows: [{ id: testId }] } = await db.query(
      "INSERT INTO project_test (project_id) VALUES ($1) RETURNING id", [projectId]));
    await db.query(
      `INSERT INTO project_test_task (test_id, position, kind, task) VALUES
       ($1, 1, 'performance', 'Find pricing'), ($1, 2, 'codebase', 'Check MCP'), ($1, 3, 'performance', 'Sign up')`,
      [testId]);
  });

  after(async () => {
    await database().query(`DELETE FROM "user" WHERE id = $1`, [userId]);
  });

  test("requires a site URL, queues performance tasks only, and blocks a second batch", async () => {
    assert.deepEqual(await queue.enqueueAgentRuns(projectId, userId, testId), { error: 409, reason: "site_url" });
    await database().query("UPDATE project SET site_url = $2 WHERE id = $1", [projectId, `${origin}/`]);
    assert.deepEqual(await queue.enqueueAgentRuns(projectId, "someone-else", testId), { error: 404, reason: "project" });
    const batch = await queue.enqueueAgentRuns(projectId, userId, testId);
    assert.equal(batch.runs, 2);
    assert.deepEqual(await queue.enqueueAgentRuns(projectId, userId, testId), { error: 409, reason: "pending" });
    const runs = await queue.listAgentRuns(projectId, userId, batch.batchId);
    assert.deepEqual(runs.map((run) => [run.position, run.task, run.status]),
      [[1, "Find pricing", "queued"], [2, "Sign up", "queued"]]);
  });

  test("claims, retries an infrastructure failure once, then records the result", async () => {
    // Assumes no other queued runs and no runner polling the same database.
    const mine = async () => {
      const run = await queue.claimAgentRun();
      assert.ok(run, "expected a queued run");
      const { rows: [row] } = await database().query("SELECT project_id FROM agent_run WHERE id = $1", [run.id]);
      assert.equal(row.project_id, projectId, "another run is queued in this database; stop the runner first");
      return run;
    };
    const first = await mine();
    assert.equal(first.attempts, 1);
    await queue.failAgentRun(first.id, first.attempts, "browser crashed", []);
    const again = await mine();
    assert.equal(again.id, first.id);
    assert.equal(again.attempts, 2);
    await queue.failAgentRun(again.id, again.attempts, "browser crashed", []);
    const second = await mine();
    await queue.finishAgentRun(second.id, { status: "passed", model: "scripted", steps: [], answer: "done" });
    const { rows } = await database().query(
      "SELECT task, status, error FROM agent_run WHERE project_id = $1 ORDER BY position", [projectId]);
    assert.deepEqual(rows, [
      { task: "Find pricing", status: "error", error: "browser crashed" },
      { task: "Sign up", status: "passed", error: null },
    ]);
  });
});
