import type { ReadinessMetric, ReadinessReport } from "@/lib/readiness";
import { actionFiles, reviewActions, type ActionReview } from "./readiness-actions";
import { repositorySnapshot } from "./repository";

export class IncompleteTreeError extends Error {}

const mcpPath = /(?:^|[./_-])mcp(?:[./_-]|$)/i;
const candidates = {
  map: /(?:^|\/)sitemap(?:\.xml)?(?:\.[cm]?[jt]s|\/route\.[jt]s)?$/i,
  robots: /(?:^|\/)robots\.(?:txt(?:\/route\.[jt]s)?|[jt]s)$/i,
  guide: /(?:^|\/)(?:agents\.md|(?:llms?|agents|bots)\.txt)$/i,
  source: /\.(?:[cm]?[jt]sx?|py|go|rs|java|cs|rb)$/i,
  entry: /(?:^|\/)(?:server|tools|index|main|app)\.[^.]+$/i,
};

type Source = { path: string; text: string };

function metric(id: ReadinessMetric["id"], sources: Source[], rules: Record<string, (file: Source) => boolean>): ReadinessMetric {
  const checks = Object.entries(rules).map(([id, matches]) => ({
    id, path: sources.find(matches)?.path ?? null,
  }));
  const passed = checks.filter((check) => check.path).length;
  return { id, checks, score: Math.round(100 * passed / checks.length) };
}

// These are static signals, not claims that a tool works or that a URL is live.
export async function analyzeReadiness(repoId: string, token: string, review?: ActionReview): Promise<ReadinessReport | null> {
  const snapshot = await repositorySnapshot(repoId, token);
  if (!snapshot) return null;
  const { files, branch, treeSha } = snapshot;
  if (snapshot.truncated || !treeSha) throw new IncompleteTreeError();

  const eligible = files.filter(({ path }) =>
    !/(?:^|\/)(?:\.|node_modules\/|vendor\/|dist\/|build\/|coverage\/|tests?\/|__tests__\/|fixtures?\/)|\.(?:spec|test)\./i.test(path));
  const matched = new Set<typeof eligible[number]>();
  function select(matches: typeof eligible, limit: number) {
    for (const file of matches) matched.add(file);
    return matches.filter(({ size, path }) => size <= 128 * 1024 && path.length <= 240)
      .sort((a, b) => Number(mcpPath.test(b.path)) - Number(mcpPath.test(a.path)) || a.path.length - b.path.length)
      .slice(0, limit);
  }
  const selected = [...new Set([
    ...select(eligible.filter(({ path }) => candidates.map.test(path)), 3),
    ...select(eligible.filter(({ path }) => candidates.robots.test(path)), 2),
    ...select(eligible.filter(({ path }) => candidates.guide.test(path)), 5),
    ...select(eligible.filter(({ path }) => candidates.source.test(path) && (mcpPath.test(path) || candidates.entry.test(path))), 6),
  ])];
  // Additional task-specific files must not change the nine baseline scores.
  const baseline = new Set(selected);
  if (review) {
    const remaining = eligible.filter((file) => !baseline.has(file) && file.size <= 128 * 1024 && file.path.length <= 240);
    const extra = actionFiles(remaining, review.tasks);
    for (const file of extra.matches) matched.add(file);
    selected.push(...extra.selected);
  }
  const sources: Source[] = [];
  const evidence: Source[] = [];
  for (let i = 0; i < selected.length; i += 4) {
    const batch = selected.slice(i, i + 4);
    const bodies = await Promise.all(batch.map(snapshot.read));
    for (const [index, text] of bodies.entries()) {
      if (text === null) return null;
      if (!text.trim() || text.includes("\0")) continue;
      const file = batch[index];
      const source = { path: file.path, text };
      if (baseline.has(file)) sources.push(source);
      if (review) evidence.push(source);
    }
  }

  const sdk = /@modelcontextprotocol\/sdk|\b(?:FastMCP|McpServer|modelcontextprotocol)\b|from mcp[. ]/i;
  const registration = /\.(?:registerTool|addTool|add_tool)\s*\(|\b(?:mcp|server|[a-z]+McpServer)\.tool\s*\(|@(?:\w+\.)?tool\b|@McpTool\b/i;
  const mcp = sources.filter(({ path, text }) => candidates.source.test(path) && (mcpPath.test(path) || sdk.test(text)));
  const maps = sources.filter(({ path }) => candidates.map.test(path) || candidates.robots.test(path));
  const guides = sources.filter(({ path }) => candidates.guide.test(path));
  const actions = review ? await reviewActions(review, evidence) : null;
  return {
    branch, treeSha, files: files.length, inspected: selected.length, skipped: matched.size - selected.length,
    metrics: [
      metric("mcp", mcp, {
        sdk: ({ text }) => sdk.test(text),
        tools: ({ text }) => registration.test(text),
        schema: ({ text }) => registration.test(text) && /\b(?:inputSchema|input_schema|z\.object|BaseModel)\b|def \w+\(\w+:\s*\w+/.test(text),
      }),
      metric("sitemap", maps, {
        map: ({ path, text }) => candidates.map.test(path) && /<(?:urlset|sitemapindex)\b|(?:function\s+|MetadataRoute\.)sitemap\b|<loc>/i.test(text),
        locations: ({ path, text }) => candidates.map.test(path) && /<loc>\s*https?:\/\/[^\s<]+|["']?url["']?\s*:\s*["'`$\w]/i.test(text),
        discovery: ({ path, text }) => candidates.robots.test(path) && /(?:^|[,{])[ \t]*sitemap[ \t]*:[ \t]*\S+/im.test(text),
      }),
      metric("instructions", guides, {
        agents: ({ path }) => /agents\.md$/i.test(path),
        guide: ({ path }) => /\.txt$/i.test(path),
        examples: ({ text }) => /\]\([^\s)]+\)|https?:\/\/\S+|```[^`]+```|\b(?:npm|pnpm|yarn|bun|make|pytest|cargo) \w+/.test(text),
      }),
    ].map((metric) => actions ? { ...metric, actions: actions[metric.id] } : metric),
  };
}
