import type { NextApiRequest, NextApiResponse } from "next";
import type { ReadinessRun } from "@/lib/readiness";
import { database } from "@/server/auth";
import { runReadiness } from "@/server/run-readiness";
import { isUuid, testRequest } from "@/server/test-request";

export const config = { maxDuration: 120 };

export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  const context = await testRequest(req, res);
  if (!context) return;
  const { id, userId } = context;
  const testId = req.body?.testId ?? null;
  if (testId !== null && !isUuid(testId)) return res.status(400).end();
  const { report, error } = await runReadiness(context, req.body ?? {}, { testId });
  if (error) return res.status(error).end();
  const result = await database().query<{ run: ReadinessRun }>(
    `INSERT INTO project_readiness_run (project_id, test_id, report)
     SELECT id, $3, $4 FROM active_project WHERE id = $1 AND user_id = $2
     RETURNING report || jsonb_build_object('id', id, 'createdAt', created_at, 'testId', test_id) AS run`,
    [id, userId, testId, report],
  );
  if (!result.rowCount) return res.status(404).end();
  return res.status(201).json(result.rows[0].run);
}
