type TreeEntry = { path: string; type: string; sha: string; size: number; mode?: string };

export async function repositorySnapshot(repoId: string, token: string) {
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
  const branch: string = repo.default_branch;
  const tree = await github(`${base}/trees/${encodeURIComponent(branch)}?recursive=1`);
  if (!tree) return null;
  const files = (tree.tree as TreeEntry[]).filter((entry) => entry.type === "blob" && entry.mode !== "120000");
  return {
    branch,
    treeSha: tree.sha as string,
    truncated: Boolean(tree.truncated),
    files,
    async read(file: TreeEntry) {
      const blob = await github(`${base}/blobs/${encodeURIComponent(file.sha)}`);
      if (!blob || blob.encoding !== "base64") return null;
      return Buffer.from(blob.content, "base64").toString("utf8");
    },
  };
}
