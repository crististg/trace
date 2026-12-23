import assert from "node:assert/strict";
import { generateKeyPairSync, randomUUID, sign } from "node:crypto";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { localSnapshot, readSuite, runSuite } from "agentexperience";
import { SignJWT } from "jose";
import { mcpFixture } from "./mcp-fixture.mjs";

// Real Better Auth handlers and PostgreSQL, with provider HTTP traffic confined
// to this test process. No real provider registrations or user data are needed.
test("Google signup → GitHub link → import → sign in with GitHub on the same account", async (t) => {
  const db = new URL(process.env.DATABASE_URL);
  assert.equal(db.host, "127.0.0.1:55432", "Run against the local TRACE database only");
  assert.equal(db.pathname, "/trace");
  const origin = "http://localhost:3000";
  const id = randomUUID();
  const googleEmail = `${id}@example.test`;
  const githubEmail = `github-${id}@example.test`;
  const otherEmail = `other-${id}@example.test`;
  const repo = { id: 42, full_name: "fixture/project", name: "project", private: true, default_branch: "trunk" };
  const prompts = [];
  const providers = [];
  let openRouterError;
  let groqError = false;
  let suggestions = ["Find a product", "Add it to the cart"];
  let suiteSuggestions = [];
  const pushSha = "abcd".repeat(10);
  let pushReads = 0;
  let actionResults;
  const decisions = [];
  let canRead = true;
  let truncated = false;
  const files = new Map();
  const { publicKey, privateKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
  let nonce;
  Object.assign(process.env, {
    BETTER_AUTH_URL: origin,
    BETTER_AUTH_SECRET: randomUUID(),
    GOOGLE_CLIENT_ID: "local-google",
    GOOGLE_CLIENT_SECRET: randomUUID(),
    GITHUB_CLIENT_ID: "local-github",
    GITHUB_CLIENT_SECRET: randomUUID(),
    OPENROUTER_API_KEY: "local-model",
    GROQ_API_KEY: "",
    GROQ_MODEL: "",
  });
  t.mock.method(globalThis, "fetch", async (input, init) => {
    const url = new URL(input.url ?? input);
    switch (url.origin + url.pathname) {
      case "https://token.actions.githubusercontent.com/.well-known/jwks":
      case "https://www.googleapis.com/oauth2/v3/certs":
        return Response.json({ keys: [{ ...publicKey.export({ format: "jwk" }), kid: id, alg: "RS256" }] });
      case "https://oauth2.googleapis.com/token": {
        const iat = Math.floor(Date.now() / 1000);
        const encode = (value) => Buffer.from(JSON.stringify(value)).toString("base64url");
        const claims = {
          sub: id, name: "Google Test", email: googleEmail, email_verified: true,
          iat, exp: iat + 300, nonce, iss: "https://accounts.google.com", aud: "local-google",
        };
        const body = `${encode({ alg: "RS256", kid: id })}.${encode(claims)}`;
        const signature = sign("sha256", Buffer.from(body), privateKey).toString("base64url");
        return Response.json({ access_token: "local-google", id_token: `${body}.${signature}`, token_type: "Bearer" });
      }
      case "https://github.com/login/oauth/access_token":
        return Response.json({ access_token: "local-github", token_type: "bearer" });
      case "https://api.github.com/user":
        return Response.json({ id, login: "fixture", email: githubEmail });
      case "https://api.github.com/user/emails":
        return Response.json([{ email: githubEmail, primary: true, verified: true }]);
      case "https://api.github.com/user/repos":
        return Response.json([repo]);
      case "https://api.github.com/repositories/42":
        return Response.json(repo);
      case `https://api.github.com/repos/fixture/project/git/commits/${pushSha}`:
        pushReads++;
        assert.equal(init.headers.Authorization, "Bearer local-github");
        return Response.json({ sha: pushSha, tree: { sha: "abcde1234567" } });
      case `https://api.github.com/repos/fixture/project/git/commits/${"1".repeat(40)}`:
        return Response.json({ sha: pushSha, tree: { sha: "abcde1234567" } });
      case "https://api.github.com/repos/fixture/project/branches/trunk":
        return Response.json({ commit: { sha: "d12cefa67890", commit: { tree: { sha: "abcde1234567" } } } });
      case "https://api.github.com/repos/fixture/project/git/trees/abcde1234567":
      case "https://api.github.com/repos/fixture/project/git/trees/trunk":
        if (!canRead) return new Response(null, { status: 403 });
        return Response.json({ sha: "abcde1234567", truncated, tree: [
          { type: "blob", path: "README.md", sha: "abcd", size: 60 },
          { type: "blob", path: "src/pages/cart.tsx" },
          { type: "blob", path: ".env.local" },
          { type: "blob", path: "credentials.ts" },
          ...Array.from(files, ([path, text], index) => ({ type: "blob", path, sha: String(index), size: text.length })),
        ] });
      case "https://api.github.com/repos/fixture/project/git/blobs/abcd":
        return Response.json({ encoding: "base64", content: Buffer.from("# Shopping cart\nPrivate paragraph").toString("base64") });
      case "https://openrouter.ai/api/v1/chat/completions":
        providers.push("openrouter");
        assert.equal(init.headers.Authorization, "Bearer local-model");
        prompts.push(JSON.parse(init.body).messages);
        if (openRouterError === "timeout") throw new DOMException("Timed out", "TimeoutError");
        if (openRouterError === "rate") return new Response(null, { status: 429 });
        if (JSON.parse(init.body).response_format.json_schema.name === "trace_suite") {
          return Response.json({ choices: [{ message: { content: JSON.stringify({ tests: suiteSuggestions }) } }] });
        }
        if (JSON.parse(init.body).response_format.json_schema.name === "mcp_step") {
          return Response.json({ choices: [{ message: { content: JSON.stringify(decisions.shift()) } }] });
        }
        if (JSON.parse(init.body).response_format.json_schema.name === "readiness_actions") {
          return Response.json({ choices: [{ message: { content: JSON.stringify({ results: actionResults }) } }] });
        }
        return Response.json({ choices: [{ message: { content: JSON.stringify({ tasks: suggestions }) } }] });
      case "https://api.groq.com/openai/v1/chat/completions": {
        providers.push("groq");
        assert.equal(init.headers.Authorization, "Bearer local-groq");
        const body = JSON.parse(init.body);
        assert.equal(body.model, "openai/gpt-oss-20b");
        assert.equal(body.response_format.json_schema.strict, true);
        prompts.push(body.messages);
        if (groqError) return new Response(null, { status: 503 });
        return Response.json({ choices: [{ message: { content: '{"tasks":["Review cart coverage"]}' } }] });
      }
      default:
        if (url.href.startsWith("https://api.github.com/repos/fixture/project/git/blobs/")) {
          const text = [...files.values()][Number(url.pathname.split("/").at(-1))];
          if (text === undefined) return new Response(null, { status: 404 });
          return Response.json({ encoding: "base64", content: Buffer.from(text).toString("base64") });
        }
        throw new Error(`Unexpected external request: ${url.origin}${url.pathname}`);
    }
  });
  const { auth, database } = await import("../src/server/auth.ts");
  const { dashboardProps, signInProps, workspaceProps } = await import("../src/server/pages.ts");
  const { default: repos } = await import("../src/pages/api/github/repos.ts");
  const { default: updateProject } = await import("../src/pages/api/projects/[id].ts");
  const { default: createTest } = await import("../src/pages/api/projects/[id]/tests.ts");
  const { default: suggest } = await import("../src/pages/api/projects/[id]/suggestions.ts");
  const { default: readiness } = await import("../src/pages/api/projects/[id]/readiness.ts");
  const { default: discover } = await import("../src/pages/api/projects/[id]/mcp.ts");
  const { default: suite } = await import("../src/pages/api/projects/[id]/suite.ts");
  const { default: ci } = await import("../src/pages/api/v1/runs.ts");
  const pool = database();
  t.after(async () => {
    await pool.query('DELETE FROM "user" WHERE email = ANY($1)', [[googleEmail, githubEmail, otherEmail]]);
    await pool.end();
  });

  function browser() {
    const jar = new Map();
    let sessionMaxAge;
    let undoUntil;
    const headers = () => ({
      origin, "content-type": "application/json",
      cookie: [...jar].map(([key, value]) => `${key}=${value}`).join("; "),
    });
    async function request(path, body, extraHeaders = {}) {
      const response = await auth().handler(new Request(`${origin}/api/auth/${path}`, {
        headers: { ...headers(), ...extraHeaders },
        method: body ? "POST" : "GET",
        body: body && JSON.stringify(body),
      }));
      for (const cookie of response.headers.getSetCookie()) {
        const [key, value] = cookie.split(";")[0].split("=");
        if (key.endsWith(".session_token")) {
          sessionMaxAge = Number(cookie.match(/Max-Age=(\d+)/i)?.[1]);
        }
        if (value) jar.set(key, value);
        else jar.delete(key);
      }
      return response;
    }
    async function assertLifetime(days) {
      const seconds = days * 86400;
      assert.equal(sessionMaxAge, seconds, "persistent cookie lifetime");
      const { session } = await (await request("get-session")).json();
      const lifetime = Date.parse(session.expiresAt) - Date.parse(session.createdAt);
      assert.ok(Math.abs(lifetime - seconds * 1000) < 1000, `expected ${days} days in PostgreSQL, got ${lifetime} ms`);
    }
    async function oauth(provider, { link = false, remember = false, rememberMethod = false } = {}) {
      const start = await request(link ? "link-social" : "sign-in/social", {
        provider, callbackURL: "/dashboard", errorCallbackURL: "/sign-in",
        additionalData: { remember, rememberMethod },
      });
      assert.equal(start.status, 200);
      const { searchParams } = new URL((await start.json()).url);
      assert.equal(searchParams.get("redirect_uri"), `${origin}/api/auth/callback/${provider}`);
      nonce = searchParams.get("nonce");
      const state = searchParams.get("state");
      const response = await request(`callback/${provider}?code=fixture&state=${encodeURIComponent(state)}`);
      return new URL(response.headers.get("location"), origin);
    }
    const res = {
      setHeader(key, value) { if (key === "X-Undo-Until") undoUntil = value; },
      status(code) { this.code = code; return this; },
      json: (data) => data,
      end() {},
    };
    return {
      request, oauth, assertLifetime,
      lastMethod: async () => (await signInProps({ req: { headers: headers(), cookies: Object.fromEntries(jar) }, res })).props.lastMethod,
      discover: async (id, body) => {
        const data = await discover({ method: "POST", headers: headers(), query: { id }, body }, res);
        return { status: res.code, data };
      },
      workspace: async (id, query) => (await workspaceProps({ req: { headers: headers() }, res, params: { id }, query })).props,
      dashboard: async (query = {}) => (await dashboardProps({ req: { headers: headers() }, res, query })).props,
      suite: async (id, action, options) => {
        const data = await suite({ method: "POST", headers: headers(), query: { id }, body: { action, ...options } }, res);
        return { status: res.code, data };
      },
      createTest: async (id, task, name, options) => {
        const body = Array.isArray(task) ? { tasks: task, name, ...options } : { task, name, ...options };
        const data = await createTest({ method: "POST", headers: headers(), query: { id }, body }, res);
        return { status: res.code, data };
      },
      suggest: async (id, kind) => {
        const data = await suggest({ method: "POST", headers: headers(), query: { id }, body: { kind, language: "en" } }, res);
        return { status: res.code, data };
      },
      run: async (id, testId, options) => {
        const data = await readiness({ method: "POST", headers: headers(), query: { id }, body: { testId, ...options } }, res);
        return { status: res.code, data };
      },
      repositories: (body) => repos({ method: body ? "POST" : "GET", headers: headers(), query: {}, body }, res),
      edit: async (id, name, description) => {
        await updateProject({ method: "PATCH", headers: headers(), query: { id }, body: { name, description } }, res);
        return res.code;
      },
      remove: async (id, name) => {
        await updateProject({ method: "DELETE", headers: headers(), query: { id }, body: { name } }, res);
        return res.code;
      },
      get undoUntil() { return undoUntil; },
      undo: async (id, deadline = undoUntil) => {
        await updateProject({ method: "POST", headers: headers(), query: { id }, body: { undoUntil: deadline } }, res);
        return res.code;
      },
    };
  }

  const first = browser();
  assert.equal(await first.lastMethod(), null);
  // First-time OAuth users get one day even when starting on the login page.
  assert.equal((await first.oauth("google", { remember: true, rememberMethod: true })).pathname, "/dashboard");
  await first.assertLifetime(1);
  assert.equal((await first.workspace()).github.accountId, null);
  assert.equal((await first.oauth("github", { link: true, rememberMethod: true })).pathname, "/dashboard");
  await first.assertLifetime(1);
  const linked = await first.workspace();
  assert.equal(linked.userName, "Google Test");
  assert.equal(linked.github.canDisconnect, true);
  assert.equal((await first.repositories()).repos[0].fullName, repo.full_name);
  const project = await first.repositories({ id: 42 });
  assert.ok(project.id);
  assert.equal((await first.repositories({ id: 42 })).id, project.id);
  await first.request("sign-out", {});
  assert.equal(await first.workspace(), undefined);
  assert.equal(await first.lastMethod(), "google", "linking GitHub is not a sign-in");
  assert.equal((await first.oauth("github", { remember: true, rememberMethod: true })).pathname, "/dashboard");
  await first.assertLifetime(10);
  assert.equal((await first.workspace()).imports[0].id, project.id);
  assert.equal((await first.workspace()).imports[0].runCount, 0);

  const second = browser();
  const credentials = { email: otherEmail, password: randomUUID() };
  const signup = await second.request("sign-up/email", { ...credentials, name: "Other" });
  assert.equal(signup.status, 200);
  await second.assertLifetime(1);
  await second.request("sign-out", {});
  assert.equal(await second.lastMethod(), null, "no optional cookie without consent");
  assert.equal((await second.request("sign-in/email", credentials, { "x-trace-remember": "1", "x-trace-remember-method": "1" })).status, 200);
  await second.assertLifetime(10);
  await second.request("sign-out", {});
  assert.equal(await second.lastMethod(), "email");
  assert.equal((await second.request("sign-in/email", credentials)).status, 200);
  await second.assertLifetime(1);
  await first.assertLifetime(10);
  assert.deepEqual((await second.workspace()).imports, []);
  assert.equal((await second.repositories()).connected, false);
  assert.equal((await second.oauth("github", { link: true })).searchParams.get("error"), "account_already_linked_to_different_user");
  assert.equal((await second.workspace()).github.accountId, null);
  await t.test("suggestions use the owner's repository and the chosen tab, without saving", async () => {
    assert.equal((await browser().suggest(project.id, "performance")).status, 401);
    assert.equal((await second.suggest(project.id, "performance")).status, 404);
    assert.equal((await first.suggest(project.id, "unknown")).status, 400);
    process.env.OPENROUTER_API_KEY = "";
    assert.equal((await first.suggest(project.id, "performance")).status, 503);
    process.env.OPENROUTER_API_KEY = "local-model";
    canRead = false;
    assert.equal((await first.suggest(project.id, "performance")).status, 409);
    assert.equal(prompts.length, 0);
    canRead = true;
    const result = await first.suggest(project.id, "performance");
    assert.deepEqual(result, { status: 200, data: { tasks: suggestions } });
    assert.match(prompts[0][0].content, /user goals/);
    assert.deepEqual(JSON.parse(prompts[0][1].content), {
      paths: ["src/pages/cart.tsx", "README.md"], headings: ["Shopping cart"],
    });
    suggestions = ["Check cart coverage in MCP tools", "Check cart coverage in MCP tools"];
    assert.deepEqual((await first.suggest(project.id, "codebase")).data.tasks, [suggestions[0]]);
    assert.match(prompts[1][0].content, /read-only codebase/);
    suggestions = [null];
    assert.equal((await first.suggest(project.id, "codebase")).status, 502);
    process.env.GROQ_API_KEY = "local-groq";
    providers.length = 0;
    suggestions = ["Open the cart"];
    assert.deepEqual((await first.suggest(project.id, "performance")).data.tasks, suggestions);
    suggestions = [];
    assert.deepEqual((await first.suggest(project.id, "performance")).data.tasks, []);
    assert.deepEqual(providers, ["openrouter", "openrouter"]);
    suggestions = [null];
    for (openRouterError of ["rate", "timeout", undefined]) {
      providers.length = 0;
      const fallback = await first.suggest(project.id, "codebase");
      assert.deepEqual(fallback, { status: 200, data: { tasks: ["Review cart coverage"] } });
      assert.deepEqual(providers, ["openrouter", "groq"]);
      assert.deepEqual(prompts.at(-1), prompts.at(-2));
    }
    groqError = true;
    assert.equal((await first.suggest(project.id, "performance")).status, 502);
    groqError = false;
    process.env.OPENROUTER_API_KEY = " ";
    providers.length = 0;
    assert.deepEqual((await first.suggest(project.id, "performance")).data.tasks, ["Review cart coverage"]);
    assert.deepEqual(providers, ["groq"]);
    assert.deepEqual((await first.workspace(project.id)).imports[0].history.entries, []);
    await pool.query("UPDATE suggestion_usage SET requests = 20 WHERE user_id = (SELECT id FROM \"user\" WHERE email = $1)", [googleEmail]);
    assert.equal((await first.suggest(project.id, "codebase")).status, 429);
  });
  await t.test("creation runs readiness once, preserves reruns and never calls a model by default", async () => {
    const modelCalls = prompts.length;
    const { data: mixed } = await first.createTest(project.id, [
      { kind: "performance", task: "Use the cart" },
      { kind: "codebase", task: "Check the sitemap" },
      { kind: "codebase", task: "Check tools" },
    ]);
    const { data: performance } = await first.createTest(project.id, "Find a product");
    assert.equal(mixed.readiness.testId, mixed.id);
    assert.equal(performance.readiness.testId, performance.id);
    assert.deepEqual(mixed.readiness.metrics.map((m) => m.score), [0, 0, 0]);
    assert.equal((await first.workspace(project.id)).imports[0].history.entries.length, 2);
    assert.equal((await browser().run(project.id)).status, 401);
    assert.equal((await second.run(project.id, mixed.id)).status, 404);
    assert.equal((await first.run(project.id, "not-an-id")).status, 400);
    assert.equal((await first.run(project.id, randomUUID())).status, 404);
    assert.equal((await first.run(project.id, performance.id)).status, 404);
    files.set("src/mcp/server.ts", 'import { McpServer } from "@modelcontextprotocol/sdk";\r\n\r\nserver.registerTool("cart", {\r\n  inputSchema: {} })');
    files.set("public/sitemap.xml", "<urlset>\n<url><loc>https://example.test/cart</loc></url></urlset>");
    files.set("AGENTS.md", "# Private instructions\nnpm test");
    files.set("public/llms.txt", "  ");
    files.set("tests/robots.txt", "Sitemap: https://example.test/sitemap.xml");
    files.set("vendor/mcp.ts", "ignored");
    files.set("packages/app/agents.txt", "a".repeat(131073));
    const { status, data: run } = await first.run(project.id, mixed.id);
    assert.equal(status, 201);
    assert.equal(run.testId, mixed.id);
    assert.equal(run.inspected, 4);
    assert.equal(run.skipped, 1);
    assert.deepEqual(run.metrics.map((m) => [m.id, m.score]), [["mcp", 100], ["sitemap", 67], ["instructions", 67]]);
    assert.equal(run.repository, "fixture/project");
    assert.equal(run.commitSha, "d12cefa67890");
    assert.equal(run.treeSha, "abcde1234567");
    assert.deepEqual(run.metrics.map((metric) => metric.checks.map((check) => check.line)), [
      [1, 3, 4], [1, 2, undefined], [1, undefined, 2],
    ]);
    assert.equal(run.metrics[0].checks[1].path, "src/mcp/server.ts");
    assert.equal(run.metrics[2].checks[1].path, null);
    assert.doesNotMatch(JSON.stringify(run), /Private instructions|local-github|registerTool/);
    const afterRerun = await first.workspace(project.id);
    assert.equal(afterRerun.imports[0].runCount, 3);
    assert.deepEqual(afterRerun.imports[0].history.entries.map((item) => item.readiness), [run, performance.readiness, mixed.readiness]);
    assert.deepEqual(afterRerun.recentRuns.map((item) => item.id), [run.id, performance.readiness.id, mixed.readiness.id]);
    const home = await first.dashboard();
    assert.equal(afterRerun.latestRuns, undefined, "full dashboard reports are not sent to other pages");
    assert.equal(home.latestRuns.hasMore, false);
    assert.deepEqual(home.latestRuns.entries, afterRerun.imports[0].history.entries.map(entry => ({
      ...entry, projectId: project.id, label: afterRerun.imports[0].label,
    })));
    assert.deepEqual((await second.dashboard()).latestRuns.entries, []);
    assert.deepEqual((await second.workspace(project.id)).recentRuns, []);
    assert.deepEqual(home.imports[0].readiness, run);
    canRead = false;
    assert.equal((await first.run(project.id)).status, 409);
    assert.equal((await first.createTest(project.id, "No access")).status, 409);
    canRead = true;
    truncated = true;
    assert.equal((await first.run(project.id)).status, 422);
    assert.equal((await first.createTest(project.id, "Incomplete tree")).status, 422);
    truncated = false;
    assert.deepEqual((await first.workspace()).imports[0].readiness, run);
    files.clear();
    const { data: next } = await first.run(project.id);
    assert.equal(next.testId, null);
    assert.deepEqual(next.metrics.map((m) => m.score), [0, 0, 0]);
    assert.deepEqual((await first.workspace()).imports[0].readiness, next);
    assert.equal(prompts.length, modelCalls);
    const entries = (await first.workspace(project.id)).imports[0].history.entries;
    assert.equal(entries.length, 4);
    assert.deepEqual(entries[0].readiness, next);
    assert.deepEqual(entries[0].tasks, []);
    assert.equal((await pool.query("SELECT id FROM project_test WHERE project_id = $1", [project.id])).rowCount, 2);
    await pool.query("DELETE FROM project_test WHERE id = ANY($1)", [[mixed.id, performance.id]]);
  });
  await t.test("opt-in action analysis uses saved codebase tasks and validates evidence before saving", async () => {
    const options = { analyzeActions: true, language: "en", tasks: ["Not a saved task"] };
    const tasks = ["Change a private cart quantity", "Find a public product page"];
    const { data: mixed } = await first.createTest(project.id, [
      { kind: "performance", task: "Live checkout" },
      ...tasks.map((task) => ({ kind: "codebase", task })),
    ]);
    const calls = prompts.length;
    assert.equal((await second.run(project.id, mixed.id, options)).status, 404);
    assert.equal((await first.run(project.id, null, options)).status, 400);
    assert.equal((await first.run(project.id, mixed.id, { ...options, language: "invalid" })).status, 400);
    assert.equal((await first.run(project.id, mixed.id, options)).status, 429);
    await pool.query('DELETE FROM suggestion_usage WHERE user_id = (SELECT id FROM "user" WHERE email = $1)', [googleEmail]);
    process.env.GROQ_API_KEY = "";
    assert.equal((await first.run(project.id, mixed.id, options)).status, 503);
    assert.equal(prompts.length, calls);

    process.env.OPENROUTER_API_KEY = "local-model";
    files.set("public/sitemap.xml", "<urlset><url><loc>https://example.test/products/apple</loc></url></urlset>");
    files.set("public/llms.txt", "To change cart quantity use set_quantity.");
    files.set("src/mcp/cart.ts", 'server.registerTool("set_quantity", { inputSchema: {} }, updateCart)');
    files.set("src/cart/quantity.tsx", 'const apiKey = "do-not-share";\n<input aria-label="Cart quantity" />');
    files.set("src/cart/credentials.ts", "private-file");
    files.set("tests/cart.ts", "fixture-only");
    const unknown = { verdict: "unknown", finding: "No matching excerpt.", nextStep: "Check product discovery.", evidence: [] };
    actionResults = [
      {
        id: 1,
        mcp: { verdict: "partial", finding: "The tool is registered.", nextStep: "Verify the handler.", evidence: [3] },
        sitemap: { verdict: "not_applicable", finding: "The cart is private.", nextStep: "", evidence: [] },
        instructions: { verdict: "partial", finding: "The guide names the tool.", nextStep: "Add an input example.", evidence: [2] },
      },
      {
        id: 2, mcp: unknown, instructions: unknown,
        sitemap: { verdict: "supported", finding: "A product URL is listed.", nextStep: "Check the live URL.", evidence: [1] },
      },
    ];
    const { status, data: run } = await first.run(project.id, mixed.id, options);
    assert.equal(status, 201);
    assert.equal(prompts.length, calls + 1);
    const [system, input] = prompts.at(-1);
    assert.equal(system.role, "system");
    assert.match(system.content, /static analysis/);
    assert.match(system.content, /untrusted data/);
    for (const category of ["MCP tool coverage", "Sitemap", "Agent instructions"]) {
      assert.ok(system.content.includes(category));
    }
    assert.doesNotMatch(system.content, /Change a private cart quantity|Find a public product page|aria-label/);
    const payload = JSON.parse(input.content);
    assert.deepEqual(payload.tasks, tasks.map((task, index) => ({ id: index + 1, task })));
    assert.equal(payload.language, "en");
    assert.ok(payload.excerpts.some(({ text }) => text.includes("aria-label")));
    assert.doesNotMatch(input.content, /Live checkout|do-not-share|private-file|fixture-only|local-github|Not a saved task/);
    assert.equal(run.actions, undefined);
    for (const metric of run.metrics) assert.deepEqual(metric.actions.map((action) => action.task), tasks);
    const [mcp, sitemap, instructions] = run.metrics;
    assert.deepEqual(mcp.actions[0].evidence, [{ path: "src/mcp/cart.ts", start: 1, end: 1 }]);
    assert.equal(sitemap.actions[0].verdict, "not_applicable");
    assert.equal(sitemap.actions[1].evidence[0].path, "public/sitemap.xml");
    assert.equal(instructions.actions[0].evidence[0].path, "public/llms.txt");
    assert.equal(instructions.actions[1].verdict, "unknown");
    assert.doesNotMatch(JSON.stringify(run), /aria-label|do-not-share/);
    assert.deepEqual(run.metrics.map((m) => m.score), [67, 67, 33]);

    const valid = actionResults;
    for (const invalid of [
      [],
      [valid[1], valid[0]],
      [{ ...valid[0], sitemap: undefined }, valid[1]],
      [{ ...valid[0], performance: unknown }, valid[1]],
      [{ ...valid[0], mcp: { ...valid[0].mcp, evidence: [999] } }, valid[1]],
      [{ ...valid[0], instructions: { ...valid[0].instructions, evidence: [] } }, valid[1]],
      [{ ...valid[0], sitemap: { ...valid[0].sitemap, verdict: "passed" } }, valid[1]],
    ]) {
      actionResults = invalid;
      assert.equal((await first.run(project.id, mixed.id, options)).status, 502);
    }
    assert.deepEqual((await first.workspace(project.id)).imports[0].history.entries[0].readiness, run);
    const drafts = tasks.map((task) => ({ task, kind: "codebase" }));
    assert.equal((await first.createTest(project.id, drafts, "Invalid report", { analyzeActions: true, language: "en" })).status, 502);
    actionResults = valid;
    const created = await first.createTest(project.id, drafts, "Auto AI", { analyzeActions: true, language: "en" });
    assert.equal(created.status, 201);
    assert.deepEqual(created.data.readiness.metrics, run.metrics);
    assert.equal((await first.workspace()).recentRuns[0].name, "Auto AI");
    await pool.query("DELETE FROM project_test WHERE id = ANY($1)", [[mixed.id, created.data.id]]);
    files.clear();
  });
  await t.test("MCP only runs approved tools and keeps live results with the correct test", async (t) => {
    const { calls, methods, product, endpoint } = await mcpFixture(t);
    await pool.query('DELETE FROM suggestion_usage WHERE user_id = (SELECT id FROM "user" WHERE email = $1)', [googleEmail]);
    assert.equal((await browser().discover(project.id, endpoint)).status, 401);
    assert.equal((await second.discover(project.id, endpoint)).status, 404);
    for (const url of ["http://example.test/mcp", "https://127.0.0.1/mcp", "https://[::1]/mcp", "https://user:password@example.test"]) {
      assert.equal((await first.discover(project.id, { url })).status, 400);
    }
    assert.deepEqual(methods, []);
    assert.equal((await first.discover(project.id, { url: endpoint.url })).status, 424);
    const catalog = await first.discover(project.id, endpoint);
    assert.equal(catalog.status, 200);
    assert.deepEqual(catalog.data.tools.map((tool) => tool.name), ["catalog", "product.find"]);
    assert.deepEqual(methods, ["initialize", "notifications/initialized", "tools/list", "tools/list", "delete"]);
    assert.deepEqual(calls, []);
    const mcp = { ...endpoint, tools: [catalog.data.tools[1].fingerprint] };
    const drafts = [
      { kind: "performance", task: "Find a pear" },
      { kind: "performance", task: "Check stock" },
      { kind: "codebase", task: "Check the sitemap" },
    ];
    assert.equal((await second.createTest(project.id, drafts, "", { mcp })).status, 404);
    assert.equal((await first.createTest(project.id, drafts, "", { mcp: { ...mcp, tools: [] } })).status, 400);
    const call = { action: "call", tool: "product.find", args: '{"query":"pear"}' };
    const done = { action: "completed", tool: "", args: "{}" };
    decisions.push(call, done, { ...call, tool: "catalog" });
    const created = await first.createTest(project.id, drafts, "MCP test", { mcp });
    assert.equal(created.status, 201);
    const live = created.data.readiness.performance;
    assert.deepEqual(live.tasks.map((task) => task.outcome), ["completed", "blocked"]);
    assert.deepEqual(live.tasks.map((task) => task.calls.length), [1, 0]);
    assert.equal(live.tasks[0].calls[0].tool, "product.find");
    assert.ok(live.tasks[0].calls[0].ok && live.tasks[0].durationMs >= 0);
    assert.deepEqual(calls, [{ name: "product.find", arguments: { query: "pear" } }]);
    assert.match(prompts.at(-2)[1].content, /fixture-result/);
    assert.doesNotMatch(JSON.stringify(prompts.slice(-3)), /fixture-bearer-value|local-github|Check the sitemap|"catalog"/);
    assert.doesNotMatch(JSON.stringify(created.data), /fixture-bearer-value|fixture-result|test-session|"query"/);
    const testId = created.data.id;
    await first.run(project.id, testId);
    const saved = (await first.workspace(project.id)).imports[0];
    assert.deepEqual(saved.performance, live);
    assert.deepEqual(saved.history.entries[1].readiness.performance, live);
    assert.equal(saved.history.entries[0].readiness.performance, undefined);
    assert.equal(calls.length, 1);
    decisions.push({ ...call, args: '{"query":"missing"}' }, done, done);
    const rerun = await first.run(project.id, testId, { mcp, tasks: ["different task"] });
    assert.equal(rerun.status, 201);
    assert.deepEqual(rerun.data.performance.tasks.map((task) => task.task), ["Find a pear", "Check stock"]);
    assert.deepEqual(rerun.data.performance.tasks.map((task) => task.outcome), ["blocked", "blocked"]);
    assert.equal(rerun.data.performance.tasks[0].calls[0].ok, false);
    decisions.push(call, call, call, call, call, done);
    const bounded = await first.run(project.id, testId, { mcp });
    assert.equal(bounded.data.performance.tasks[0].outcome, "limit");
    assert.equal(bounded.data.performance.tasks[0].calls.length, 4);
    product.description = "Changed definition";
    assert.equal((await first.run(project.id, testId, { mcp })).status, 424);
    assert.equal(calls.length, 6);
    assert.equal(methods.at(-1), "delete");
    const beforeLimit = methods.length;
    await pool.query('UPDATE suggestion_usage SET requests = 20 WHERE user_id = (SELECT id FROM "user" WHERE email = $1)', [googleEmail]);
    assert.equal((await first.discover(project.id, endpoint)).status, 429);
    assert.equal((await first.run(project.id, testId, { mcp })).status, 429);
    assert.equal(methods.length, beforeLimit);
    await pool.query("DELETE FROM project_test WHERE id = $1", [testId]);
  });
  await t.test("the owner can create tests and page through run history", async () => {
    const previousRuns = (await first.workspace()).imports[0].runCount;
    const task = "Find the project settings";
    assert.equal((await browser().createTest(project.id, task)).status, 401);
    assert.equal((await second.createTest(project.id, task)).status, 404);
    assert.equal((await first.createTest(project.id, "  ")).status, 400);
    assert.equal((await first.createTest(project.id, "a".repeat(2001))).status, 400);
    const saved = await first.createTest(project.id, ` ${task} `);
    assert.equal(saved.status, 201);
    assert.deepEqual(saved.data.tasks, [{ task, kind: "performance" }]);
    assert.equal(saved.data.name, null);
    const tasks = [
      { kind: "performance", task: "Find a product" },
      { kind: "performance", task: "Open cart" },
      { kind: "codebase", task: "Check sitemap" },
      { kind: "codebase", task: "Review cart tool coverage" },
    ];
    assert.equal((await second.createTest(project.id, tasks)).status, 404);
    assert.equal((await first.createTest(project.id, [])).status, 400);
    assert.equal((await first.createTest(project.id, tasks, "a".repeat(121))).status, 400);
    assert.equal((await first.createTest(project.id, [...tasks, { kind: "invalid", task }])).status, 400);
    assert.equal((await first.createTest(project.id, Array(11).fill(tasks[0]))).status, 400);
    const combined = await first.createTest(project.id, tasks, " Storefront ");
    assert.equal(combined.status, 201);
    assert.equal(combined.data.name, "Storefront");
    assert.deepEqual(combined.data.tasks, tasks);
    const firstEntry = (await first.workspace(project.id)).imports[0].history.entries[0];
    assert.deepEqual(firstEntry.tasks, tasks);
    assert.equal(firstEntry.name, "Storefront");
    assert.deepEqual(firstEntry.readiness, combined.data.readiness);
    assert.equal((await pool.query("SELECT id FROM project_test WHERE project_id = $1", [project.id])).rowCount, 2);
    assert.equal((await pool.query("SELECT id FROM project_test_task WHERE test_id = $1", [combined.data.id])).rowCount, 4);
    assert.deepEqual((await second.workspace(project.id)).imports, []);
    for (let i = 0; i < 9; i++) assert.equal((await first.run(project.id)).status, 201);
    const latest = (await first.workspace(project.id)).imports[0].history;
    assert.equal(latest.hasMore, true);
    assert.deepEqual(latest.entries[9], firstEntry);
    const earlier = (await first.workspace(project.id, { page: "2" })).imports[0].history;
    assert.equal(earlier.hasMore, false);
    assert.equal(earlier.entries[0].testId, saved.data.id);
    const linked = (await first.workspace(project.id, { run: saved.data.readiness.id })).imports[0];
    assert.equal(linked.history.page, 2);
    assert.equal(linked.history.entries[0].id, saved.data.readiness.id);
    assert.equal(linked.runCount, previousRuns + 11, "count all runs, not tasks or just one page");
    const draft = await pool.query("INSERT INTO project_test (project_id) VALUES ($1) RETURNING id", [project.id]);
    const withDraft = (await first.workspace(project.id)).imports[0];
    assert.equal(withDraft.history.entries[0].readiness, null);
    assert.equal(withDraft.runCount, linked.runCount, "saved-only tests are not runs");
    assert.deepEqual((await first.workspace()).recentRuns.map((run) => run.id), latest.entries.slice(0, 8).map((entry) => entry.id));
    const home = await first.dashboard();
    const allRuns = [...latest.entries, ...earlier.entries];
    for (let page = 1; page <= Math.ceil(allRuns.length / 3); page++) {
      const result = await first.dashboard({ page: String(page) });
      assert.equal(result.latestRuns.page, page);
      assert.equal(result.latestRuns.hasMore, page * 3 < allRuns.length);
      assert.deepEqual(result.latestRuns.entries.map(entry => entry.id),
        allRuns.slice((page - 1) * 3, page * 3).map(entry => entry.id));
      assert.deepEqual(result.recentRuns, home.recentRuns, "paging does not replace the sidebar history");
    }
    assert.deepEqual((await first.dashboard()).latestRuns, home.latestRuns, "returning keeps the original runs");
    await pool.query("DELETE FROM project_test WHERE id = $1", [draft.rows[0].id]);
  });
  await t.test("only the owner can edit project details and re-import preserves edits", async () => {
    assert.equal(await browser().edit(project.id, "Shop", ""), 401);
    assert.equal(await second.edit(project.id, "Shop", ""), 404);
    assert.equal(await first.edit(project.id, "  ", ""), 400);
    assert.equal(await first.edit(project.id, "Two\nlines", ""), 400);
    assert.equal(await first.edit(project.id, "a".repeat(121), ""), 400);
    assert.equal(await first.edit(project.id, "Shop", "a".repeat(1001)), 400);
    assert.equal(await first.edit(project.id, " Shop ", " Cart and checkout "), 204);
    assert.equal((await first.repositories({ id: 42 })).id, project.id);
    const workspace = await first.workspace();
    assert.equal(workspace.imports[0].label, "Shop");
    assert.equal(workspace.imports[0].description, "Cart and checkout");
    assert.equal(workspace.imports[0].repo, repo.full_name);
    assert.equal(workspace.recentRuns[0].label, "Shop");
    assert.equal(await first.remove(project.id, repo.name), 404);
    assert.equal(await first.edit(project.id, repo.name, ""), 204);
  });
  const workflow = ".github/workflows/trace.yml";
  async function dispatch(overrides = {}, body = { projectId: project.id }) {
    const ref = overrides.ref ?? "refs/heads/feature/sdk";
    const token = await new SignJWT({
      repository_id: "42", repository: repo.full_name, sha: pushSha, ref, ref_type: "branch",
      workflow_ref: `${repo.full_name}/${workflow}@${ref}`, event_name: "push", run_id: "75", run_attempt: "1",
      ...overrides,
    }).setProtectedHeader({ alg: "RS256", kid: id }).setIssuedAt().setExpirationTime("5m")
      .setIssuer("https://token.actions.githubusercontent.com").setAudience(origin).sign(privateKey);
    const headers = { authorization: `Bearer ${token}`, "content-type": "application/json" };
    const res = { setHeader() {}, status(code) { this.code = code; return this; }, end() {}, json: data => data };
    const data = await ci({ method: "POST", headers, body }, res);
    return { status: res.code, data };
  }

  await t.test("SDK runs pin the signed commit, deduplicate delivery and isolate branch history", async t => {
    const settings = { workflow, enabled: true, branches: ["feature/sdk", "trunk"] };
    assert.equal((await first.suite(project.id, "settings")).data.enabled, false);
    assert.equal((await dispatch()).status, 403);
    assert.equal((await browser().suite(project.id, "run")).status, 401);
    assert.equal((await second.suite(project.id, "configure", settings)).status, 404);
    assert.equal((await first.suite(project.id, "configure", { ...settings, branches: ["*"] })).status, 400);
    assert.equal((await first.suite(project.id, "configure", settings)).status, 200);
    assert.equal((await dispatch({ event_name: "pull_request" })).status, 401);
    assert.equal((await dispatch({ repository_id: "43" })).status, 403);
    assert.equal((await dispatch({ ref: "refs/heads/unlisted" })).status, 403);
    assert.equal((await dispatch({ workflow_ref: "fixture/project/.github/workflows/other.yml@refs/heads/feature/sdk" })).status, 403);
    assert.equal((await dispatch({}, { projectId: project.id, sha: pushSha })).status, 400);
    assert.equal((await dispatch({ sha: "1".repeat(40) })).status, 424);
    assert.equal(pushReads, 0);
    assert.equal((await first.suite(project.id, "run")).status, 422, "missing manifest");
    const calls = prompts.length;
    files.set("AGENTS.md", "# Setup\nnpm test");
    files.set("trace.json", JSON.stringify({ version: 1, tests: [
      { id: "command", name: "Command", assert: { kind: "contains", path: "AGENTS.md", text: "npm test" } },
      { id: "guide", name: "Guide", assert: { kind: "signal", signal: "instructions.agents" } },
      { id: "score", name: "Readiness", assert: { kind: "score", category: "instructions", min: 67 } },
      { id: "doc", name: "Docs", assert: { kind: "fileExists", path: "AGENTS.md" } },
    ] }));
    const dir = await mkdtemp(join(tmpdir(), "trace-parity-"));
    t.after(() => rm(dir, { recursive: true, force: true }));
    for (const [file, text] of files) await writeFile(join(dir, file), text);
    const local = await localSnapshot(dir);
    const expected = await runSuite(await readSuite(local), local);
    const initial = await first.suite(project.id, "run");
    assert.equal(initial.status, 200);
    assert.equal(initial.data.passed, true);
    const before = (await first.workspace(project.id)).imports[0];
    assert.deepEqual(before.readiness.suite.results, expected.results);
    assert.deepEqual(before.readiness.metrics, expected.metrics);
    assert.equal(before.readiness.suite.source, "dashboard");
    files.set("AGENTS.md", "# Setup");
    const [one, two] = await Promise.all([dispatch(), dispatch()]);
    const completed = [one, two].find(result => result.status === 200);
    assert.ok(completed, JSON.stringify([one, two]));
    assert.equal(completed.data.passed, false);
    assert.deepEqual(await dispatch(), completed);
    assert.equal(pushReads, 1);
    const after = (await first.workspace(project.id)).imports[0];
    assert.equal(after.runCount, before.runCount + 1);
    assert.deepEqual(after.readiness, before.readiness);
    const run = after.history.entries[0].readiness;
    assert.equal(run.commitSha, pushSha);
    assert.equal(run.branch, "feature/sdk");
    assert.equal(run.suite.hash, before.readiness.suite.hash);
    assert.equal(run.suite.passed, false);
    const [ciRun, dashboardRun] = (await first.dashboard()).latestRuns.entries;
    assert.equal(ciRun.id, run.id);
    assert.equal(ciRun.readiness.branch, "feature/sdk");
    assert.equal(ciRun.readiness.suite.passed, false);
    assert.equal(dashboardRun.readiness.suite.passed, true);
    assert.equal(run.suite.workflowUrl, "https://github.com/fixture/project/actions/runs/75/attempts/1");
    assert.equal(completed.data.url, `/dashboard/projects/${project.id}/history?run=${run.id}#run-${run.id}`);
    assert.equal((await dispatch({ ref: "refs/heads/trunk", run_id: "76" })).status, 200);
    assert.equal((await first.workspace(project.id)).imports[0].readiness.suite.passed, false);
    await pool.query(
      `INSERT INTO project_ci_delivery (project_id, github_run, attempt, started_at)
       VALUES ($1, '75', '2', now() - interval '2 minutes')`, [project.id]);
    const retry = await dispatch({ run_attempt: "2" });
    assert.equal(retry.status, 200, "an interrupted attempt can be reclaimed");
    assert.notEqual(retry.data.url, completed.data.url);
    assert.deepEqual(await dispatch({ run_attempt: "2" }), retry);
    assert.equal((await first.suite(project.id, "configure", { ...settings, enabled: false })).status, 200);
    assert.equal((await dispatch()).status, 403);
    assert.equal((await first.suite(project.id, "configure", settings)).status, 200);
    assert.equal(prompts.length, calls, "no AI requests during execution");
  });
  await t.test("traceAI only drafts validated checks with evidence; no run or automatic changes", async () => {
    const before = (await first.workspace()).imports[0].runCount;
    const generate = () => first.suite(project.id, "generate", { language: "en" });
    await pool.query('UPDATE suggestion_usage SET requests = 20 WHERE user_id = (SELECT id FROM "user" WHERE email = $1)', [googleEmail]);
    assert.equal((await generate()).status, 429);
    await pool.query('DELETE FROM suggestion_usage WHERE user_id = (SELECT id FROM "user" WHERE email = $1)', [googleEmail]);
    process.env.GROQ_API_KEY = "";
    suiteSuggestions = [{ id: "guide", name: "Agent instructions", key: "instructions.agents" }];
    const draft = await generate();
    assert.equal(draft.status, 200);
    assert.deepEqual(draft.data.suite.tests[0].assert, { kind: "signal", signal: "instructions.agents" });
    assert.doesNotMatch(prompts.at(-1)[1].content, /Private paragraph|credentials.ts|\.env.local|local-github|# Setup/);
    suiteSuggestions[0].key = "file:../instructions.md";
    assert.equal((await generate()).status, 502);
    assert.equal((await first.workspace()).imports[0].runCount, before);
    files.clear();
  });
  await t.test("manual SDK runs require fresh MCP approvals; CI never inherits them", async t => {
    const { endpoint, calls, product } = await mcpFixture(t);
    const before = (await first.workspace()).imports[0].runCount;
    const modelCalls = prompts.length;
    files.set("trace.json", JSON.stringify({ version: 1, tests: [{
      id: "stock", name: "In stock", assert: {
        kind: "mcp", tool: "product.find", arguments: { query: "structured" },
        expect: { path: ["products", "0", "inStock"], equals: true },
      },
    }] }));
    const { data } = await first.discover(project.id, { ...endpoint, suite: true });
    assert.deepEqual(data.tools.map(tool => tool.name), ["product.find"]);
    const mcp = { ...endpoint, tools: [data.tools[0].fingerprint] };
    assert.equal((await second.suite(project.id, "run", { mcp })).status, 404);
    assert.equal((await first.suite(project.id, "run")).status, 424);
    assert.deepEqual(calls, []);
    const result = await first.suite(project.id, "run", { mcp });
    assert.equal(result.status, 200);
    assert.equal(result.data.passed, true);
    const latest = (await first.workspace(project.id)).imports[0].history.entries[0].readiness;
    assert.equal(latest.suite.results[0].observed, "matched");
    assert.doesNotMatch(JSON.stringify(latest), /fixture-bearer|fixture-result|test-session|query|127\.0\.0\.1/);
    product.description = "Definition changed";
    assert.equal((await first.suite(project.id, "run", { mcp })).status, 424);
    assert.equal((await dispatch({ run_id: "120" })).status, 424);
    assert.equal(calls.length, 1);
    assert.equal((await first.workspace()).imports[0].runCount, before + 1);
    assert.equal(prompts.length, modelCalls);
    files.clear();
  });
  assert.equal((await first.request("unlink-account", { accountId: linked.github.accountId })).status, 200);
  assert.equal((await dispatch()).status, 403);
  assert.equal((await first.suite(project.id, "run")).status, 409);
  assert.equal((await first.run(project.id)).status, 409);
  assert.equal((await first.repositories()).connected, false);
  assert.equal((await first.suggest(project.id, "codebase")).status, 409);
  await first.request("sign-out", {});
  assert.equal(await first.lastMethod(), "github");
  assert.equal((await first.oauth("google")).pathname, "/dashboard");
  await first.assertLifetime(1);
  assert.equal((await first.workspace()).imports[0].id, project.id);
  await first.request("sign-out", {});
  assert.equal((await first.oauth("google", { remember: true })).pathname, "/dashboard");
  await first.assertLifetime(10);

  // A GitHub-first signup is connected immediately, but cannot remove its
  // sole login method or inherit imports from the previous account.
  const githubOnly = browser();
  assert.equal((await githubOnly.oauth("github", { remember: true })).pathname, "/dashboard");
  await githubOnly.assertLifetime(1);
  const created = await githubOnly.workspace();
  assert.ok(created.github.accountId);
  assert.equal(created.github.canDisconnect, false);
  assert.deepEqual(created.imports, []);
  assert.equal((await githubOnly.request("unlink-account", { accountId: created.github.accountId })).status, 400);
  assert.equal((await githubOnly.repositories()).connected, true);

  await t.test("removal requires the owner and exact name, even after disconnecting GitHub", async () => {
    assert.equal(await browser().remove(project.id, repo.name), 401);
    assert.equal(await second.remove(project.id, repo.name), 404);
    assert.equal(await first.remove(project.id, ""), 400);
    assert.equal(await first.remove(project.id, "Project"), 404);
    assert.equal(await first.remove(project.id, "project "), 404);
    const before = await first.workspace(project.id);
    assert.equal(before.imports[0].id, project.id);
    assert.equal(await first.remove(project.id, repo.name), 204);
    const deadline = first.undoUntil;
    assert.ok(Date.parse(deadline) > Date.now());
    assert.deepEqual((await first.workspace()).imports, []);
    assert.deepEqual((await first.workspace()).recentRuns, []);
    assert.equal(await first.edit(project.id, "Hidden", ""), 404);
    assert.equal((await first.run(project.id)).status, 404);
    assert.equal(await browser().undo(project.id, deadline), 401);
    assert.equal(await second.undo(project.id, deadline), 404);
    assert.equal(await first.undo(project.id, "invalid"), 400);
    assert.equal(await first.undo(project.id), 204);
    assert.deepEqual((await first.workspace(project.id)).imports, before.imports);
    assert.equal(await first.undo(project.id), 404);
    assert.equal(await first.remove(project.id, repo.name), 204);
    assert.equal(await first.undo(project.id, deadline), 404, "an old toast cannot restore a later deletion");
    const expired = new Date(Date.now() - 1000).toISOString();
    await pool.query("UPDATE project SET undo_until = $2 WHERE id = $1", [project.id, expired]);
    assert.equal(await first.undo(project.id, expired), 404);
    assert.deepEqual((await first.workspace()).imports, []);
    assert.equal((await pool.query("SELECT id FROM project_readiness_run WHERE project_id = $1", [project.id])).rowCount, 0);
    assert.equal((await pool.query("SELECT id FROM project_test WHERE project_id = $1", [project.id])).rowCount, 0);
    assert.deepEqual((await first.workspace()).imports, []);
    assert.equal(await first.remove(project.id, repo.name), 404);
  });

  await t.test("removing an example only affects the current workspace", async () => {
    assert.equal(await first.remove("web-app", "Web App"), 400);
    assert.deepEqual((await first.workspace()).removedExampleIds, []);
    assert.equal(await first.edit("web-app", "Demo", "Local example"), 204);
    assert.deepEqual((await first.workspace()).exampleEdits, [{ id: "web-app", label: "Demo", description: "Local example" }]);
    assert.deepEqual((await second.workspace()).exampleEdits, []);
    assert.equal(await first.remove("web-app", "Web app"), 400);
    assert.equal(await first.remove("web-app", "Demo"), 204);
    assert.equal(await first.edit("web-app", "Again", ""), 404);
    assert.deepEqual((await first.workspace()).exampleEdits, []);
    assert.deepEqual((await first.workspace()).removedExampleIds, ["web-app"]);
    assert.deepEqual((await second.workspace()).removedExampleIds, []);
    assert.equal(await second.undo("web-app", first.undoUntil), 404);
    assert.equal(await first.undo("web-app"), 204);
    const restored = await first.workspace();
    assert.deepEqual(restored.removedExampleIds, []);
    assert.deepEqual(restored.exampleEdits, [{ id: "web-app", label: "Demo", description: "Local example" }]);
  });
});
