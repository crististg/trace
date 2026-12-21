import type { NextApiRequest, NextApiResponse } from "next";
import { enqueueAgentRuns, listAgentRuns } from "@/server/agent-runs";
import { database } from "@/server/auth";
import { modelProviders } from "@/server/model";
import { parseSiteUrl } from "@/server/site-url";
import { isUuid, reserveModelRequest, testRequest } from "@/server/test-request";

export const config = { api: { bodyParser: { sizeLimit: "4kb" } } };

// Agent performance runs are queued here and executed by the separate runner (npm run runner).
export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  const context = await testRequest(req, res);
  if (!context) return;
  const { id, userId } = context;
  const { action, siteUrl, testId, batchId } = req.body ?? {};
  const db = database();

  if (action === "settings") {
    const { rows: [project] } = await db.query<{ site_url: string | null }>(
      "SELECT site_url FROM project WHERE id = $1 AND user_id = $2", [id, userId]);
    if (!project) return res.status(404).end();
    return res.status(200).json({ siteUrl: project.site_url, runs: await listAgentRuns(id, userId) });
  }

  if (action === "site") {
    const url = siteUrl === null || siteUrl === "" ? null : parseSiteUrl(siteUrl);
    if (siteUrl && !url) return res.status(400).json({ error: "Enter a public http(s) URL." });
    const result = await db.query(
      "UPDATE project SET site_url = $3 WHERE id = $1 AND user_id = $2", [id, userId, url]);
    return result.rowCount ? res.status(200).json({ siteUrl: url }) : res.status(404).end();
  }

  if (action === "start") {
    if (!isUuid(testId)) return res.status(400).end();
    if (!modelProviders().length) return res.status(503).json({ error: "No model provider is configured." });
    if (!await reserveModelRequest(userId)) return res.status(429).end();
    const result = await enqueueAgentRuns(id, userId, testId);
    if ("error" in result) return res.status(result.error).json({ error: result.reason });
    return res.status(202).json(result);
  }

  if (action === "status") {
    if (!isUuid(batchId)) return res.status(400).end();
    const runs = await listAgentRuns(id, userId, batchId);
    return runs.length ? res.status(200).json({ runs }) : res.status(404).end();
  }

  return res.status(400).end();
}
