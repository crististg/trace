import { randomUUID } from "node:crypto";
import { database } from "./auth";

export type AgentStep = {
  action: string;
  target?: string;
  result: string;
  url: string;
};

export type AgentRunStatus = "queued" | "running" | "passed" | "failed" | "error";

export type ClaimedRun = {
  id: string;
  task: string;
  site_url: string;
  attempts: number;
};

export const maxAttempts = 2;
// A run must finish well inside its lease, or another runner may claim it again.
export const leaseSeconds = 300;

/**
 * Queues one run per performance task of an owned test. Only one batch per project
 * may be pending, so repeated clicks cannot fan out paid browser sessions.
 */
export async function enqueueAgentRuns(projectId: string, userId: string, testId: string) {
  const client = await database().connect();
  try {
    await client.query("BEGIN");
    const { rows: [project] } = await client.query<{ site_url: string | null }>(
      "SELECT site_url FROM project WHERE id = $1 AND user_id = $2 FOR UPDATE",
      [projectId, userId],
    );
    if (!project) return rollback(client, { error: 404 as const, reason: "project" });
    if (!project.site_url) return rollback(client, { error: 409 as const, reason: "site_url" });
    const pending = await client.query(
      "SELECT 1 FROM agent_run WHERE project_id = $1 AND status IN ('queued', 'running') LIMIT 1",
      [projectId],
    );
    if (pending.rowCount) return rollback(client, { error: 409 as const, reason: "pending" });
    const batchId = randomUUID();
    const inserted = await client.query(
      `INSERT INTO agent_run (batch_id, project_id, test_id, position, task, site_url)
       SELECT $1, $2, t.id, row_number() OVER (ORDER BY item.position), item.task, $4
       FROM project_test t JOIN project_test_task item ON item.test_id = t.id
       WHERE t.id = $3 AND t.project_id = $2 AND item.kind = 'performance'`,
      [batchId, projectId, testId, project.site_url],
    );
    if (!inserted.rowCount) return rollback(client, { error: 404 as const, reason: "tasks" });
    await client.query("COMMIT");
    await database().query("NOTIFY agent_run").catch(() => {});
    return { batchId, runs: inserted.rowCount };
  } catch (error) {
    await client.query("ROLLBACK").catch(() => {});
    throw error;
  } finally {
    client.release();
  }
}

async function rollback<T>(client: { query: (sql: string) => Promise<unknown> }, value: T) {
  await client.query("ROLLBACK");
  return value;
}

/** Recent batches of an owned project, newest first. Steps are omitted unless one batch is requested. */
export async function listAgentRuns(projectId: string, userId: string, batchId?: string) {
  const { rows } = await database().query(
    `SELECT r.id, r.batch_id, r.test_id, r.position, r.task, r.site_url, r.status, r.attempts, r.model,
            r.answer, r.error, r.created_at, r.started_at, r.finished_at
            ${batchId ? ", r.steps" : ""}
     FROM agent_run r JOIN project p ON p.id = r.project_id
     WHERE r.project_id = $1 AND p.user_id = $2 ${batchId ? "AND r.batch_id = $3" : ""}
     ORDER BY r.created_at DESC, r.position
     LIMIT 100`,
    batchId ? [projectId, userId, batchId] : [projectId, userId],
  );
  return rows;
}

/** Claims the oldest queued run, or one whose runner died and let its lease expire. */
export async function claimAgentRun(): Promise<ClaimedRun | null> {
  const { rows } = await database().query<ClaimedRun>(
    `UPDATE agent_run SET status = 'running', attempts = attempts + 1,
       lease_until = now() + make_interval(secs => $1), started_at = now()
     WHERE id = (
       SELECT id FROM agent_run
       WHERE status = 'queued' OR (status = 'running' AND lease_until < now() AND attempts < $2)
       ORDER BY created_at, position
       FOR UPDATE SKIP LOCKED LIMIT 1
     )
     RETURNING id, task, site_url, attempts`,
    [leaseSeconds, maxAttempts],
  );
  return rows[0] ?? null;
}

export async function finishAgentRun(id: string, result: {
  status: "passed" | "failed";
  model: string | null;
  steps: AgentStep[];
  answer: string | null;
}) {
  await database().query(
    `UPDATE agent_run SET status = $2, model = $3, steps = $4, answer = $5, error = NULL,
       lease_until = NULL, finished_at = now()
     WHERE id = $1 AND status = 'running'`,
    [id, result.status, result.model, JSON.stringify(result.steps), result.answer],
  );
}

/** Infrastructure failures are retried once; the task's own failure is not. */
export async function failAgentRun(id: string, attempts: number, message: string, steps: AgentStep[]) {
  const retry = attempts < maxAttempts;
  await database().query(
    `UPDATE agent_run SET status = $2, error = $3, steps = $4, lease_until = NULL,
       finished_at = CASE WHEN $2 = 'error' THEN now() END
     WHERE id = $1 AND status = 'running'`,
    [id, retry ? "queued" : "error", message.slice(0, 500), JSON.stringify(steps)],
  );
}

/** Expired leases that used every attempt become errors instead of looping forever. */
export async function expireAgentRuns() {
  await database().query(
    `UPDATE agent_run SET status = 'error', error = 'Runner stopped before finishing', lease_until = NULL,
       finished_at = now()
     WHERE status = 'running' AND lease_until < now() AND attempts >= $1`,
    [maxAttempts],
  );
}
