import { createRemoteJWKSet, jwtVerify, type JWTVerifyGetKey } from "jose";

export type CiIdentity = {
  repoId: string;
  repository: string;
  branch: string;
  sha: string;
  workflow: string;
  runId: string;
  attempt: string;
};

const issuer = "https://token.actions.githubusercontent.com";
const githubKeys = createRemoteJWKSet(new URL("/.well-known/jwks", issuer));

function isId(value: unknown): value is string {
  return typeof value === "string" && /^[1-9]\d*$/.test(value);
}

export async function verifyCiIdentity(
  token: string,
  audience: string,
  getKey: JWTVerifyGetKey = githubKeys,
): Promise<CiIdentity> {
  const { payload } = await jwtVerify(token, getKey, {
    issuer,
    audience,
    algorithms: ["RS256"],
    requiredClaims: ["exp", "iat"],
    maxTokenAge: "10m",
  });
  const {
    repository_id: repoId, repository, sha, ref, workflow_ref: workflowRef,
    run_id: runId, run_attempt: attempt,
  } = payload;

  if (payload.event_name !== "push" || payload.ref_type !== "branch" ||
      !isId(repoId) || !isId(runId) || !isId(attempt) ||
      typeof repository !== "string" || !/^[\w-]+\/[\w.-]+$/.test(repository) ||
      typeof sha !== "string" || !/^[a-f0-9]{40}$/.test(sha) ||
      typeof ref !== "string" || !/^refs\/heads\/[^\s/]+(?:\/[^\s/]+)*$/.test(ref) ||
      typeof workflowRef !== "string" || !workflowRef.startsWith(`${repository}/`) ||
      !workflowRef.endsWith(`@${ref}`) ||
      (payload.job_workflow_ref !== undefined && payload.job_workflow_ref !== workflowRef)) {
    throw new Error("Invalid GitHub Actions identity");
  }

  // Match the complete signed ref, including branches containing '/' or '@'.
  const workflow = workflowRef.slice(repository.length + 1, -(ref.length + 1));
  if (!/^\.github\/workflows\/[\w.-]+\.ya?ml$/.test(workflow)) {
    throw new Error("Invalid GitHub Actions workflow");
  }

  return { repoId, repository, branch: ref.slice("refs/heads/".length), sha, workflow, runId, attempt };
}
