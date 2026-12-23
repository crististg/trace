import { createLocalJWKSet, exportJWK, generateKeyPair, SignJWT } from "jose";
import { verifyCiIdentity } from "./ci-identity";

const audience = "https://trace.example";
const now = Math.floor(Date.now() / 1000);
const claims = {
  iss: "https://token.actions.githubusercontent.com",
  aud: audience,
  iat: now,
  nbf: now - 5,
  exp: now + 300,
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

let privateKey: CryptoKey;
let keys: ReturnType<typeof createLocalJWKSet>;

beforeAll(async () => {
  const pair = await generateKeyPair("RS256");
  privateKey = pair.privateKey;
  keys = createLocalJWKSet({ keys: [{ ...await exportJWK(pair.publicKey), kid: "fixture" }] });
});

async function sign(overrides: Record<string, unknown> = {}, key = privateKey) {
  return new SignJWT({ ...claims, ...overrides })
    .setProtectedHeader({ alg: "RS256", kid: "fixture" })
    .sign(key);
}

describe("verifyCiIdentity", () => {
  it("extracts the signed repository, branch, workflow and run identity", async () => {
    await expect(verifyCiIdentity(await sign(), audience, keys)).resolves.toEqual({
      repoId: "78421",
      repository: "org/project",
      branch: "main",
      sha: claims.sha,
      workflow: ".github/workflows/trace.yml",
      runId: "9007199254740993",
      attempt: "2",
    });
  });

  it("keeps a branch name that contains a slash and an at sign", async () => {
    const ref = "refs/heads/release/v1@beta";
    const workflow_ref = `org/project/.github/workflows/check.yaml@${ref}`;
    await expect(verifyCiIdentity(await sign({ ref, workflow_ref, job_workflow_ref: workflow_ref }), audience, keys))
      .resolves.toMatchObject({
        branch: "release/v1@beta",
        workflow: ".github/workflows/check.yaml",
      });
  });

  it("rejects a token signed with an untrusted key", async () => {
    const other = await generateKeyPair("RS256");
    await expect(verifyCiIdentity(await sign({}, other.privateKey), audience, keys))
      .rejects.toMatchObject({ code: "ERR_JWS_SIGNATURE_VERIFICATION_FAILED" });
  });

  it.each([
    ["a different issuer", { iss: "https://other.example" }],
    ["a different audience", { aud: "https://other.example" }],
    ["an expired token", { exp: now - 1 }],
    ["a token that is not yet valid", { nbf: now + 300 }],
    ["a token older than ten minutes", { iat: now - 900 }],
  ])("rejects %s", async (_label, override) => {
    await expect(verifyCiIdentity(await sign(override), audience, keys)).rejects.toThrow();
  });

  it.each([
    ["a pull request event", { event_name: "pull_request_target" }],
    ["a tag ref", { ref_type: "tag", ref: "refs/tags/main", workflow_ref: "org/project/.github/workflows/trace.yml@refs/tags/main" }],
    ["a workflow outside .github/workflows", { workflow_ref: "org/project/trace.yml@refs/heads/main" }],
    ["a workflow path that walks upward", { workflow_ref: "org/project/.github/workflows/../trace.yml@refs/heads/main" }],
    ["a reusable workflow from another repository", { job_workflow_ref: "fork/project/.github/workflows/trace.yml@refs/heads/main" }],
    ["a numeric repository id", { repository_id: 42 }],
    ["a short commit sha", { sha: "abc123" }],
  ])("rejects %s", async (_label, override) => {
    await expect(verifyCiIdentity(await sign(override), audience, keys)).rejects.toThrow("Invalid GitHub Actions");
  });
});
