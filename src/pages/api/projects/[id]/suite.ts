import type { NextApiRequest, NextApiResponse } from "next";
import { languageOptions } from "@/lib/translations";
import { database } from "@/server/auth";
import { parseSelection, suiteMcp } from "@/server/mcp";
import { modelProviders } from "@/server/model";
import { runDashboardSuite } from "@/server/suites";
import { reserveModelRequest, testRequest } from "@/server/test-request";
import { suggestSuite } from "@/server/test-suggestions";

export const config = { api: { bodyParser: { sizeLimit: "16kb" } }, maxDuration: 90 };

function validBranch(branch: unknown) {
  return typeof branch === "string" && /^[\p{L}\p{N}_@+-][\p{L}\p{N}_.@+/-]{0,199}$/u.test(branch) &&
    !branch.includes("..") && branch.split("/").every((part) =>
      part && !part.startsWith(".") && !part.endsWith(".") && !part.endsWith(".lock"));
}

export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  const context = await testRequest(req, res);
  if (!context) return;
  const { id, userId } = context;
  const { action, enabled, workflow, branches } = req.body ?? {};
  const db = database();
  const { rows: [project] } = await db.query<{
    github_repo_id: string; enabled: boolean | null; workflow: string | null; branches: string[] | null;
  }>(
    `SELECT p.github_repo_id, c.enabled, c.workflow, c.branches FROM active_project p
     LEFT JOIN project_ci c ON c.project_id = p.id WHERE p.id = $1 AND p.user_id = $2`, [id, userId]);
  if (!project) return res.status(404).end();
  if (action === "settings") {
    return res.status(200).json({
      projectId: id, enabled: project.enabled ?? false,
      branches: project.branches ?? ["main"], workflow: project.workflow ?? ".github/workflows/trace.yml",
    });
  }
  if (action === "configure") {
    if (typeof enabled !== "boolean" || typeof workflow !== "string" ||
        !/^\.github\/workflows\/[\w.-]{1,120}\.ya?ml$/.test(workflow) ||
        !Array.isArray(branches) || !branches.length || branches.length > 20 || !branches.every(validBranch)) {
      return res.status(400).end();
    }
    const config = await db.query(
      `INSERT INTO project_ci (project_id, account_id, enabled, workflow, branches)
       SELECT p.id, a.id, $3, $4, $5 FROM active_project p
       JOIN account a ON a."userId" = p.user_id AND a."providerId" = 'github'
       WHERE p.id = $1 AND p.user_id = $2
       ON CONFLICT (project_id) DO UPDATE SET account_id = EXCLUDED.account_id,
         enabled = EXCLUDED.enabled, workflow = EXCLUDED.workflow, branches = EXCLUDED.branches`,
      [id, userId, enabled, workflow, branches]);
    if (!config.rowCount) return res.status(409).end();
    return res.status(200).json({ projectId: id, enabled, workflow, branches });
  }
  if (action !== "run" && action !== "generate") return res.status(400).end();
  const token = await context.githubToken();
  if (!token) return res.status(409).end();
  if (action === "run") {
    const selection = parseSelection(req.body.mcp);
    if (req.body.mcp !== undefined && !selection) return res.status(400).end();
    if (selection && !await reserveModelRequest(userId)) return res.status(429).end();
    const result = await runDashboardSuite(id, userId, project.github_repo_id, token,
      selection ? suiteMcp(selection) : undefined);
    if ("error" in result) return res.status(result.error).end();
    return res.status(200).json(result);
  }
  const language = languageOptions.find(({ value }) => value === req.body.language)?.value;
  if (!language) return res.status(400).end();
  const providers = modelProviders();
  if (!providers.length) return res.status(503).end();
  if (!await reserveModelRequest(userId)) return res.status(429).end();
  try {
    const result = await suggestSuite(project.github_repo_id, token, language, providers);
    if (!result) return res.status(409).end();
    return res.status(200).json(result);
  } catch {
    return res.status(502).end();
  }
}
