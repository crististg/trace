import { fromNodeHeaders } from "better-auth/node";
import type { NextApiRequest, NextApiResponse } from "next";
import { auth, database } from "@/server/auth";
import { purgeExpiredProjects } from "@/server/project-deletion";

type Repository = {
  id: number;
  name: string;
  full_name: string;
  description: string | null;
  private: boolean;
};

function summarize(repo: Repository) {
  return {
    id: repo.id,
    name: repo.name,
    fullName: repo.full_name,
    description: repo.description ?? "",
    private: repo.private,
  };
}

export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  res.setHeader("Cache-Control", "private, no-store");
  if (req.method !== "GET" && req.method !== "POST") {
    res.setHeader("Allow", "GET, POST");
    return res.status(405).end();
  }
  const headers = fromNodeHeaders(req.headers);
  const api = auth().api;
  const session = await api.getSession({ headers });
  if (!session) return res.status(401).end();

  const importing = req.method === "POST";
  const id = req.body?.id;
  if (importing) {
    if (req.headers.origin !== new URL(auth().options.baseURL as string).origin ||
        !req.headers["content-type"]?.startsWith("application/json")) {
      return res.status(403).end();
    }
    if (!Number.isSafeInteger(id) || id <= 0) return res.status(400).end();
  }
  const page = Number(req.query.page ?? 1);
  if (!Number.isSafeInteger(page) || page < 1) return res.status(400).end();
  const account = (await api.listUserAccounts({ headers })).find((a) => a.providerId === "github");
  if (!account) return res.status(200).json({ connected: false, repos: [] });

  const token = await api.getAccessToken({ headers, body: { accountId: account.id } }).catch(() => null);
  if (!token?.accessToken) return res.status(200).json({ connected: false, repos: [] });

  // Re-read the selected repository under this user's authorization. Never
  // accept repository names or descriptions supplied by the browser.
  const path = importing ? `/repositories/${id}` : `/user/repos?per_page=100&sort=updated&page=${page}`;
  const response = await fetch(`https://api.github.com${path}`, {
    headers: {
      Accept: "application/vnd.github+json",
      Authorization: `Bearer ${token.accessToken}`,
      "User-Agent": "TRACE",
    },
    redirect: "error",
    signal: AbortSignal.timeout(10000),
    cache: "no-store",
  }).catch(() => null);
  if (response?.status === 401) return res.status(200).json({ connected: false, repos: [] });
  if (!response?.ok) return res.status(response?.status === 404 ? 404 : 502).end();

  if (!importing) {
    const repos: Repository[] = await response.json();
    return res.status(200).json({
      connected: true,
      repos: repos.map(summarize),
      hasMore: response.headers.get("link")?.includes('rel="next"') ?? false,
    });
  }

  const repo = summarize(await response.json());
  if (repo.id !== id) return res.status(502).end();
  // Re-import during the grace period restores the original; after it, start fresh.
  await purgeExpiredProjects();
  const result = await database().query<{ id: string }>(
    `INSERT INTO project (user_id, github_repo_id, label, description, repo)
     VALUES ($1, $2, $3, $4, $5)
     ON CONFLICT (user_id, github_repo_id) DO UPDATE SET
       label = CASE WHEN project.customized THEN project.label ELSE excluded.label END,
       description = CASE WHEN project.customized THEN project.description ELSE excluded.description END,
       repo = excluded.repo, undo_until = NULL
     WHERE project.undo_until IS NULL OR project.undo_until > now()
     RETURNING id`,
    [session.user.id, repo.id, repo.name, repo.description, repo.fullName],
  );
  if (!result.rowCount) return res.status(409).end();
  return res.status(200).json({ id: result.rows[0].id });
}
