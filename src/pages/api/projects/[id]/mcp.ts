import type { NextApiRequest, NextApiResponse } from "next";
import { database } from "@/server/auth";
import { parseEndpoint, withMcp } from "@/server/mcp";
import { reserveModelRequest, testRequest } from "@/server/test-request";

export const config = { maxDuration: 20, api: { bodyParser: { sizeLimit: "16kb" } } };

export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  const context = await testRequest(req, res);
  if (!context) return;
  const { id, userId } = context;
  const endpoint = parseEndpoint(req.body);
  if (!endpoint) return res.status(400).end();
  const owned = await database().query("SELECT 1 FROM active_project WHERE id = $1 AND user_id = $2", [id, userId]);
  if (!owned.rowCount) return res.status(404).end();
  if (!await reserveModelRequest(userId)) return res.status(429).end();
  try {
    const tools = await withMcp(endpoint, AbortSignal.timeout(15000), async (_, tools) =>
      tools.filter(tool => req.body.suite !== true || tool.readOnly)
        .map(({ name, description, fingerprint }) => ({ name, description, fingerprint })));
    return res.status(200).json({ tools });
  } catch {
    return res.status(424).end();
  }
}
