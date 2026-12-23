import type { NextApiRequest, NextApiResponse } from "next";
import { isTestKind } from "@/lib/test-tasks";
import { languageOptions } from "@/lib/translations";
import { database } from "@/server/auth";
import { modelProviders } from "@/server/model";
import { reserveModelRequest, testRequest } from "@/server/test-request";
import { repositoryFeatures, suggestTasks } from "@/server/test-suggestions";

export const config = { maxDuration: 60 };

export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  const context = await testRequest(req, res);
  if (!context) return;
  const { id, userId } = context;
  const kind = req.body?.kind;
  const language = languageOptions.find(({ value }) => value === req.body?.language)?.value;
  if (!isTestKind(kind) || !language) return res.status(400).end();
  const { rows } = await database().query<{ github_repo_id: string }>(
    "SELECT github_repo_id FROM active_project WHERE id = $1 AND user_id = $2", [id, userId],
  );
  if (!rows.length) return res.status(404).end();
  const providers = modelProviders();
  if (!providers.length) return res.status(503).end();
  const token = await context.githubToken();
  if (!token) return res.status(409).end();

  if (!await reserveModelRequest(userId)) return res.status(429).end();

  try {
    const features = await repositoryFeatures(rows[0].github_repo_id, token);
    if (!features) return res.status(409).end();
    if (!features.paths.length && !features.headings.length) return res.status(200).json({ tasks: [] });
    const tasks = await suggestTasks(features, kind, language, providers);
    return res.status(200).json({ tasks });
  } catch {
    return res.status(502).end();
  }
}
