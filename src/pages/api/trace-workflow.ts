import { readFile } from "node:fs/promises";
import { join } from "node:path";
import type { NextApiRequest, NextApiResponse } from "next";

export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  if (req.method !== "GET") {
    res.setHeader("Allow", "GET");
    return res.status(405).end();
  }
  // Keep the path static so Next.js includes the example in the production trace.
  const workflow = await readFile(join(process.cwd(), "examples/github-actions/trace.yml"));
  res.setHeader("Content-Type", "application/yaml; charset=utf-8");
  res.setHeader("Content-Disposition", 'attachment; filename="trace.yml"');
  return res.status(200).send(workflow);
}
