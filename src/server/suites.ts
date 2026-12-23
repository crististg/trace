import type { McpRunner } from "agentexperience/core";
import { auth, database } from "./auth";
import type { CiIdentity } from "./ci-identity";
import { runCommittedSuite } from "./run-readiness";

type Result = { error: number } | { passed: boolean; url: string };
type Run = { id: string; passed: boolean };

function completed(projectId: string, run: Run) {
  return { passed: run.passed, url: `/dashboard/projects/${projectId}/history?run=${run.id}#run-${run.id}` };
}

export async function runDashboardSuite(projectId: string, userId: string, repoId: string, token: string, runner?: McpRunner): Promise<Result> {
  const result = await runCommittedSuite(repoId, token, "default", { runner });
  if (!result.report) return { error: result.error };
  const { rows } = await database().query<Run>(
    `INSERT INTO project_readiness_run (project_id, report)
     SELECT id, $3 FROM active_project WHERE id = $1 AND user_id = $2
     RETURNING id, (report #>> '{suite,passed}')::boolean AS passed`, [projectId, userId, result.report]);
  return rows.length ? completed(projectId, rows[0]) : { error: 404 };
}

// The caller supplies a project UUID, never a user ID, credential, commit or test body.
export async function runCiSuite(projectId: string, identity: CiIdentity): Promise<Result> {
  const { repoId, workflow, branch, runId, attempt, sha, repository } = identity;
  const db = database();
  const { rows: [binding] } = await db.query<{ user_id: string; account_id: string }>(
    `SELECT p.user_id, c.account_id FROM active_project p
     JOIN project_ci c ON c.project_id = p.id
     JOIN account a ON a.id = c.account_id AND a."userId" = p.user_id AND a."providerId" = 'github'
     WHERE p.id = $1 AND p.github_repo_id::text = $2 AND c.enabled
       AND c.workflow = $3 AND $4 = ANY(c.branches)`, [projectId, repoId, workflow, branch]);
  if (!binding) return { error: 403 };

  // A crashed request can be retried. The previous lease can no longer publish a report.
  const delivery = [projectId, runId, attempt];
  const { rows: [reservation] } = await db.query<{ lease: string }>(
    `INSERT INTO project_ci_delivery AS d (project_id, github_run, attempt) VALUES ($1, $2, $3)
     ON CONFLICT (project_id, github_run, attempt) DO UPDATE SET lease = gen_random_uuid(), started_at = now()
     WHERE d.report_id IS NULL AND d.started_at < now() - interval '90 seconds'
     RETURNING lease`, delivery);
  if (!reservation) {
    const { rows: [existing] } = await db.query<Run>(
      `SELECT r.id, (r.report #>> '{suite,passed}')::boolean AS passed
       FROM project_ci_delivery d JOIN project_readiness_run r ON r.id = d.report_id
       WHERE d.project_id = $1 AND d.github_run = $2 AND d.attempt = $3`, delivery);
    return existing ? completed(projectId, existing) : { error: 409 };
  }

  let saved = false;
  try {
    const credentials = await auth().api.getAccessToken({
      body: { userId: binding.user_id, accountId: binding.account_id },
    }).catch(() => null);
    if (!credentials?.accessToken) return { error: 403 };
    const workflowUrl = `https://github.com/${repository}/actions/runs/${runId}/attempts/${attempt}`;
    const result = await runCommittedSuite(repoId, credentials.accessToken, { branch, sha }, { workflowUrl });
    if (!result.report) return { error: result.error === 409 ? 424 : result.error };

    // Fence concurrent retries and recheck consent after the remote reads, in one statement.
    const { rows: [run] } = await db.query<Run>(
      `WITH inserted AS (
         INSERT INTO project_readiness_run (project_id, report)
         SELECT p.id, $2 FROM project_ci_delivery d
         JOIN active_project p ON p.id = d.project_id JOIN project_ci c ON c.project_id = p.id
         WHERE d.lease = $1 AND d.report_id IS NULL AND c.enabled AND c.account_id = $3
           AND c.workflow = $4 AND $5 = ANY(c.branches)
         FOR UPDATE OF d
         RETURNING id, (report #>> '{suite,passed}')::boolean AS passed
       )
       UPDATE project_ci_delivery d SET report_id = inserted.id FROM inserted
       WHERE d.lease = $1 RETURNING inserted.id, inserted.passed`,
      [reservation.lease, result.report, binding.account_id, workflow, branch]);
    if (!run) return { error: 409 };
    saved = true;
    return completed(projectId, run);
  } finally {
    if (!saved) await db.query("DELETE FROM project_ci_delivery WHERE lease = $1 AND report_id IS NULL", [reservation.lease]);
  }
}
