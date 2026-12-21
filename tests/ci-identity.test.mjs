import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { createLocalJWKSet, exportJWK, generateKeyPair, SignJWT } from "jose";
import { verifyCiIdentity } from "../src/server/ci-identity.ts";

const { privateKey, publicKey } = await generateKeyPair("RS256");
const keys = createLocalJWKSet({ keys: [{ ...await exportJWK(publicKey), kid: "fixture" }] });
const audience = "https://trace.example";
const now = Math.floor(Date.now() / 1000);
const claims = {
  iss: "https://token.actions.githubusercontent.com",
  aud: audience,
  iat: now, nbf: now - 5, exp: now + 300,
  event_name: "push",
  repository_id: "78421",
  repository: "org/project",
  sha: "abc12345".repeat(5),
  ref_type: "branch",
  ref: "refs/heads/main",
  workflow_ref: "org/project/.github/workflows/trace.yml@refs/heads/main",
  run_id: "9007199254740993",
  run_attempt: "2",
};

async function verify(overrides = {}, key = privateKey) {
  const token = await new SignJWT({ ...claims, ...overrides })
    .setProtectedHeader({ alg: "RS256", kid: "fixture" })
    .sign(key);
  return verifyCiIdentity(token, audience, keys);
}

test("extracts only the signed run identity without losing precision", async () => {
  assert.deepEqual(await verify(), {
    repoId: "78421", repository: "org/project", branch: "main", sha: claims.sha,
    workflow: ".github/workflows/trace.yml", runId: "9007199254740993", attempt: "2",
  });
  const ref = "refs/heads/release/v1@beta";
  const workflow_ref = `org/project/.github/workflows/check.yaml@${ref}`;
  const identity = await verify({ ref, workflow_ref, job_workflow_ref: workflow_ref });
  assert.equal(identity.branch, "release/v1@beta");
  assert.equal(identity.workflow, ".github/workflows/check.yaml");
});

test("requires the trusted key, issuer, audience and a current token", async () => {
  const other = await generateKeyPair("RS256");
  await assert.rejects(verify({}, other.privateKey), { code: "ERR_JWS_SIGNATURE_VERIFICATION_FAILED" });
  for (const override of [
    { iss: "https://other.example" }, { aud: "https://other.example" },
    { exp: now - 1 }, { nbf: now + 300 }, { iat: now - 900 },
  ]) {
    await assert.rejects(verify(override), JSON.stringify(override));
  }
});

test("requires all identity fields in the signed token", async () => {
  for (const field of Object.keys(claims).filter((field) => field !== "nbf")) {
    await assert.rejects(verify({ [field]: undefined }), `missing ${field}`);
  }
  for (const override of [
    { repository_id: 42 }, { run_attempt: "0" }, { run_id: "not-an-id" },
    { sha: "abc123" }, { sha: "z".repeat(40) },
  ]) {
    await assert.rejects(verify(override), JSON.stringify(override));
  }
});

test("only accepts a push from the same repository, branch and workflow", async () => {
  for (const override of [
    { event_name: "pull_request_target" }, { event_name: "workflow_dispatch" },
    { ref_type: "tag" }, { ref: "refs/tags/main", workflow_ref: "org/project/.github/workflows/trace.yml@refs/tags/main" },
    { ref: "refs/heads/other" }, { repository: "fork/project" },
    { workflow_ref: "org/project/trace.yml@refs/heads/main" },
    { workflow_ref: "org/project/.github/workflows/../trace.yml@refs/heads/main" },
    { job_workflow_ref: "fork/project/.github/workflows/trace.yml@refs/heads/main" },
  ]) {
    await assert.rejects(verify(override), JSON.stringify(override));
  }
});

test("the downloadable workflow propagates pass, fail and infrastructure errors", async (t) => {
  const dir = await mkdtemp(join(tmpdir(), "trace-actions-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const workflow = await readFile(new URL("../examples/github-actions/trace.yml", import.meta.url), "utf8");
  const script = workflow.split("<<'NODE'\n")[1].split("\n          NODE")[0];
  for (const code of [0, 1, 2]) {
    const summary = join(dir, `summary-${code}`);
    const setup = `
      globalThis.fetch = async (url, options) => {
        if (url.origin === "https://actions.example" && url.searchParams.get("audience") === "https://trace.example")
          return Response.json({value: "fixture"});
        if (url.href !== "https://trace.example/api/v1/runs" || options.headers.Authorization !== "Bearer fixture"
            || JSON.parse(options.body).projectId !== "project") throw Error();
        return Response.json({passed: ${code === 0}, url: "/dashboard/report"}, {status: ${code === 2 ? 422 : 200}});
      };
    `;
    const run = spawnSync(process.execPath, ["--input-type=module"], {
      input: setup + script, encoding: "utf8", cwd: dir,
      env: { TRACE_URL: audience, TRACE_PROJECT_ID: "project", GITHUB_STEP_SUMMARY: summary,
        ACTIONS_ID_TOKEN_REQUEST_URL: "https://actions.example", ACTIONS_ID_TOKEN_REQUEST_TOKEN: "request" },
    });
    assert.equal(run.status, code, run.stderr);
    const text = await readFile(summary, "utf8");
    assert.match(text, code === 2 ? /422/ : /https:\/\/trace.example\/dashboard\/report/);
    assert.doesNotMatch(text, /fixture/);
  }
});
