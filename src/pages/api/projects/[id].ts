import type { NextApiRequest, NextApiResponse } from "next";
import { fromNodeHeaders } from "better-auth/node";
import { exampleProjects } from "@/lib/example-projects";
import { auth, database } from "@/server/auth";

const projectId = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  res.setHeader("Cache-Control", "private, no-store");
  if (req.method !== "DELETE") {
    res.setHeader("Allow", "DELETE");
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
  const name = req.body?.name;
  if (typeof id !== "string" || typeof name !== "string" || !name.trim() || name.includes("\0")) {
    return res.status(400).end();
  }

  const example = Object.values(exampleProjects).find((item) => item.id === id);
  if (example) {
    if (name !== example.label) return res.status(400).end();
    await database().query(
      "INSERT INTO removed_example_project (user_id, project_id) VALUES ($1, $2) ON CONFLICT DO NOTHING",
      [session.user.id, id],
    );
    return res.status(204).end();
  }

  if (!projectId.test(id)) return res.status(400).end();
  // Check ownership and the current name in the same statement as removal.
  const result = await database().query(
    "DELETE FROM project WHERE id = $1 AND user_id = $2 AND label = $3",
    [id, session.user.id, name],
  );
  return res.status(result.rowCount === 1 ? 204 : 404).end();
}
