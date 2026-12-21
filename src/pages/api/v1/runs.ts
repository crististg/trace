import type { NextApiRequest, NextApiResponse } from "next";
import { auth } from "@/server/auth";
import { verifyCiIdentity } from "@/server/ci-identity";
import { runCiSuite } from "@/server/suites";
import { isUuid } from "@/server/test-request";

export const config = { api: { bodyParser: { sizeLimit: "1kb" } }, maxDuration: 300 };

export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  res.setHeader("Cache-Control", "private, no-store");
  if (req.method !== "POST") {
    res.setHeader("Allow", "POST");
    return res.status(405).end();
  }

  const token = req.headers.authorization?.match(/^Bearer (\S+)$/i)?.[1];
  if (!token) return res.status(401).end();
  if (req.headers["content-type"]?.split(";")[0].trim().toLowerCase() !== "application/json") {
    return res.status(415).end();
  }
  const projectId = req.body?.projectId;
  if (!isUuid(projectId) || Object.keys(req.body).length !== 1) return res.status(400).end();

  try {
    const audience = new URL(auth().options.baseURL as string).origin;
    const identity = await verifyCiIdentity(token, audience).catch(() => null);
    if (!identity) return res.status(401).end();

    const result = await runCiSuite(projectId, identity);
    if ("error" in result) return res.status(result.error).end();
    return res.status(200).json({ passed: result.passed, url: result.url });
  } catch {
    return res.status(500).end();
  }
}
