import type { Entry } from "agentexperience/core";

type TreeEntry = Entry & { type: string; sha: string; mode?: string };
export type Revision = "default" | { branch: string; sha: string };

export async function repositorySnapshot(repoId: string, token: string, revision?: Revision) {
  const signal = AbortSignal.timeout(15000);
  async function github(path: string) {
    const response = await fetch(`https://api.github.com${path}`, {
      headers: { Authorization: `Bearer ${token}`, Accept: "application/vnd.github+json", "User-Agent": "TRACE" },
      redirect: "error",
      cache: "no-store",
      signal,
    });
    if ([401, 403, 404].includes(response.status)) return null;
    if (!response.ok) throw new Error("Repository unavailable");
    return response.json();
  }

  // Resolve the immutable import ID with the current account, including after a rename.
  const repo = await github(`/repositories/${repoId}`);
  if (!repo || String(repo.id) !== repoId || !/^[\w.-]+\/[\w.-]+$/.test(repo.full_name)) return null;
  const base = `/repos/${repo.full_name}/git`;
  const defaultBranch: string = repo.default_branch;
  const branch = typeof revision === "object" ? revision.branch : defaultBranch;
  // A tree SHA is not a GitHub blob permalink. Resolve both IDs together so
  // moving the branch during a scan cannot change what a citation points to.
  let commitSha: string | undefined;
  let treeId: string | undefined;
  if (typeof revision === "object") {
    if (!/^[0-9a-f]{40}$/.test(revision.sha)) return null;
    const commit = await github(`${base}/commits/${revision.sha}`);
    if (commit?.sha !== revision.sha) return null;
    commitSha = commit.sha;
    treeId = commit.tree?.sha;
  } else if (revision === "default") {
    const head = await github(`/repos/${repo.full_name}/branches/${encodeURIComponent(branch)}`);
    commitSha = head?.commit?.sha;
    treeId = head?.commit?.commit?.tree?.sha;
  }
  if (revision && (!commitSha || !treeId)) return null;
  const tree = await github(`${base}/trees/${encodeURIComponent(treeId ?? branch)}?recursive=1`);
  if (!tree?.sha || (treeId && tree.sha !== treeId)) return null;
  const files = (tree.tree as TreeEntry[]).filter((entry) => entry.type === "blob" && entry.mode !== "120000");
  const byPath = new Map(files.map((file) => [file.path, file]));
  return {
    repository: repo.full_name as string,
    defaultBranch,
    commitSha,
    branch,
    treeSha: tree.sha as string,
    truncated: Boolean(tree.truncated),
    files,
    async read(entry: Entry) {
      const file = byPath.get(entry.path);
      if (!file || file.size > 128 * 1024) return null;
      const blob = await github(`${base}/blobs/${encodeURIComponent(file.sha)}`);
      if (!blob || blob.encoding !== "base64") return null;
      return Buffer.from(blob.content, "base64").toString("utf8");
    },
  };
}
