import type { NextApiRequest, NextApiResponse } from "next";
import { fromNodeHeaders } from "better-auth/node";
import { exampleProjects } from "@/lib/example-projects";
import { auth, database } from "@/server/auth";
import { removeProject, restoreProject } from "@/server/project-deletion";

const projectId = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  res.setHeader("Cache-Control", "private, no-store");
  if (req.method !== "DELETE" && req.method !== "PATCH" && req.method !== "POST") {
    res.setHeader("Allow", "PATCH, DELETE, POST");
    return res.status(405).end();
  }

  const { api, options } = auth();
  const session = await api.getSession({ headers: fromNodeHeaders(req.headers) });
  if (!session) return res.status(401).end();
  if (req.headers.origin !== new URL(options.baseURL as string).origin ||
      req.headers["content-type"]?.split(";")[0].trim() !== "application/json") {
    return res.status(403).end();
  }

  const { id } = req.query;
  if (typeof id !== "string") return res.status(400).end();
  const example = Object.values(exampleProjects).find((item) => item.id === id);
  if (!example && !projectId.test(id)) return res.status(400).end();

  if (req.method === "POST") {
    const until = req.body?.undoUntil;
    if (typeof until !== "string" || !Number.isFinite(Date.parse(until))) return res.status(400).end();
    const restored = await restoreProject(id, session.user.id, new Date(until), Boolean(example));
    return res.status(restored ? 204 : 404).end();
  }

  const name = req.body?.name;
  if (typeof name !== "string" || !name.trim() || name.includes("\0")) return res.status(400).end();

  if (req.method === "PATCH") {
    const description = req.body?.description;
    if (name.length > 120 || /[\r\n]/.test(name) || typeof description !== "string" ||
        description.length > 1000 || description.includes("\0")) {
      return res.status(400).end();
    }
    const result = await database().query(
      example
        ? `INSERT INTO example_project_edit (project_id, user_id, label, description)
           SELECT $1, $2, $3, $4 WHERE NOT EXISTS (
             SELECT 1 FROM removed_example_project WHERE project_id = $1 AND user_id = $2
           )
           ON CONFLICT (user_id, project_id) DO UPDATE SET
             label = excluded.label, description = excluded.description`
        : `UPDATE active_project SET label = $3, description = $4, customized = true
           WHERE id = $1 AND user_id = $2`,
      [id, session.user.id, name.trim(), description.trim()],
    );
    return res.status(result.rowCount === 1 ? 204 : 404).end();
  }

  const until = await removeProject(id, session.user.id, name, example?.label);
  if (!until) return res.status(example ? 400 : 404).end();
  res.setHeader("X-Undo-Until", until);
  return res.status(204).end();
}
