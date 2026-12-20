import type { NextApiRequest, NextApiResponse } from "next";
import type { ReadinessRun } from "@/lib/readiness";
import { parseTasks } from "@/lib/test-tasks";
import { database } from "@/server/auth";
import { runReadiness } from "@/server/run-readiness";
import { testRequest } from "@/server/test-request";

export const config = { maxDuration: 60 };

export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  const context = await testRequest(req, res);
  if (!context) return;
  const tasks = parseTasks(req.body?.tasks === undefined
    ? [{ kind: req.body?.kind ?? "performance", task: req.body?.task }]
    : req.body.tasks);
  const name = req.body?.name ?? "";
  if (!tasks || typeof name !== "string" || name.length > 120 || name.includes("\0")) return res.status(400).end();

  const codebase = tasks.filter(({ kind }) => kind === "codebase").map(({ task }) => task);
  const { report, error } = await runReadiness(context, req.body, { tasks: codebase });
  if (error) return res.status(error).end();

  // Commit the test, ordered tasks and first run together, after network I/O.
  const result = await database().query<{ id: string; readiness: ReadinessRun }>(
    `WITH saved AS (
       INSERT INTO project_test (project_id, name)
       SELECT id, $3 FROM project WHERE id = $1 AND user_id = $2
       RETURNING id, name, project_id
     ), added AS (
       INSERT INTO project_test_task (test_id, position, kind, task)
       SELECT saved.id, position, item->>'kind', item->>'task'
       FROM saved CROSS JOIN jsonb_array_elements($4::jsonb) WITH ORDINALITY AS tasks(item, position)
     ), started AS (
       INSERT INTO project_readiness_run (project_id, test_id, report)
       SELECT project_id, id, $5 FROM saved
       RETURNING id, test_id, created_at, report
     )
     SELECT saved.id, name, $4::jsonb AS tasks,
            report || jsonb_build_object('id', started.id, 'createdAt', created_at, 'testId', saved.id) AS readiness
     FROM saved JOIN started ON started.test_id = saved.id`,
    [context.id, context.userId, name.trim() || null, JSON.stringify(tasks), report],
  );
  if (!result.rowCount) return res.status(404).end();
  return res.status(201).json(result.rows[0]);
}
