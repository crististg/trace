import { fromNodeHeaders } from "better-auth/node";
import type { NextApiRequest, NextApiResponse } from "next";
import { auth, database } from "./auth";

// Suggestions, action reviews, MCP discovery and agent decisions share one hourly budget.
export async function reserveModelRequest(userId: string) {
  const quota = await database().query(
    `INSERT INTO suggestion_usage AS usage (user_id) VALUES ($1)
     ON CONFLICT (user_id) DO UPDATE SET
       requests = CASE WHEN usage.window_start <= now() - interval '1 hour' THEN 1 ELSE usage.requests + 1 END,
       window_start = CASE WHEN usage.window_start <= now() - interval '1 hour' THEN now() ELSE usage.window_start END
     WHERE usage.requests < 20 OR usage.window_start <= now() - interval '1 hour'`,
    [userId],
  );
  return Boolean(quota.rowCount);
}

export function isUuid(value: unknown): value is string {
  return typeof value === "string" && /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(value);
}

export async function testRequest(req: NextApiRequest, res: NextApiResponse) {
  res.setHeader("Cache-Control", "private, no-store");
  if (req.method !== "POST") {
    res.setHeader("Allow", "POST");
    res.status(405).end();
    return;
  }
  const { api, options } = auth();
  const headers = fromNodeHeaders(req.headers);
  const session = await api.getSession({ headers });
  if (!session) {
    res.status(401).end();
    return;
  }
  if (req.headers.origin !== new URL(options.baseURL as string).origin ||
      req.headers["content-type"]?.split(";")[0].trim() !== "application/json") {
    res.status(403).end();
    return;
  }
  const { id } = req.query;
  if (!isUuid(id)) {
    res.status(400).end();
    return;
  }
  async function githubToken() {
    const account = (await api.listUserAccounts({ headers })).find((item) => item.providerId === "github");
    if (!account) return null;
    const token = await api.getAccessToken({ headers, body: { accountId: account.id } }).catch(() => null);
    return token?.accessToken ?? null;
  }
  return { id, userId: session.user.id, githubToken };
}
