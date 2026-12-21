export type Entry = { path: string; size: number };
export type Snapshot = {
  files: Entry[];
  read(file: Entry): Promise<string | null>;
  truncated?: boolean;
};
export type Source = { path: string; text: string };
export type Metric = {
  id: "mcp" | "sitemap" | "instructions";
  score: number;
  checks: { id: string; path: string | null; line?: number }[];
};
export class IncompleteScanError extends Error {}
export const maxBytes = 128 * 1024;

const mcpPath = /(?:^|[./_-])mcp(?:[./_-]|$)/i;
const candidates = {
  map: /(?:^|\/)sitemap(?:\.xml)?(?:\.[cm]?[jt]s|\/route\.[jt]s)?$/i,
  robots: /(?:^|\/)robots\.(?:txt(?:\/route\.[jt]s)?|[jt]s)$/i,
  guide: /(?:^|\/)(?:agents\.md|(?:llms?|agents|bots)\.txt)$/i,
  source: /\.(?:[cm]?[jt]sx?|py|go|rs|java|cs|rb)$/i,
  entry: /(?:^|\/)(?:server|tools|index|main|app)\.[^.]+$/i,
};

function metric(id: Metric["id"], sources: Source[], rules: Record<string, (file: Source) => number>): Metric {
  const checks = Object.entries(rules).map(([id, locate]) => {
    for (const file of sources) {
      const index = locate(file);
      if (index < 0) continue;
      const line = file.text.slice(0, index).split(/\r\n?|\n/).length;
      return { id, path: file.path, line };
    }
    return { id, path: null };
  });
  return { id, checks, score: Math.round(100 * checks.filter((check) => check.path).length / checks.length) };
}

// These are static signals, not claims that a tool works or that a URL is live.
function metrics(sources: Source[]) {
  const sdk = /@modelcontextprotocol\/sdk|\b(?:FastMCP|McpServer|modelcontextprotocol)\b|from mcp[. ]/i;
  const registration = /\.(?:registerTool|addTool|add_tool)\s*\(|\b(?:mcp|server|[a-z]+McpServer)\.tool\s*\(|@(?:\w+\.)?tool\b|@McpTool\b/i;
  const mcp = sources.filter(({ path, text }) => candidates.source.test(path) && (mcpPath.test(path) || sdk.test(text)));
  const maps = sources.filter(({ path }) => candidates.map.test(path) || candidates.robots.test(path));
  const guides = sources.filter(({ path }) => candidates.guide.test(path));
  return [
    metric("mcp", mcp, {
      sdk: ({ text }) => text.search(sdk),
      tools: ({ text }) => text.search(registration),
      schema: ({ text }) => registration.test(text)
        ? text.search(/\b(?:inputSchema|input_schema|z\.object|BaseModel)\b|def \w+\(\w+:\s*\w+/) : -1,
    }),
    metric("sitemap", maps, {
      map: ({ path, text }) => candidates.map.test(path) ? text.search(/<(?:urlset|sitemapindex)\b|(?:function\s+|MetadataRoute\.)sitemap\b|<loc>/i) : -1,
      locations: ({ path, text }) => candidates.map.test(path) ? text.search(/<loc>\s*https?:\/\/[^\s<]+|["']?url["']?\s*:\s*["'`$\w]/i) : -1,
      discovery: ({ path, text }) => candidates.robots.test(path) ? text.search(/(?:^|[,{])[ \t]*sitemap[ \t]*:[ \t]*\S+/im) : -1,
    }),
    metric("instructions", guides, {
      agents: ({ path, text }) => /agents\.md$/i.test(path) ? text.search(/\S/) : -1,
      guide: ({ path, text }) => /\.txt$/i.test(path) ? text.search(/\S/) : -1,
      examples: ({ text }) => text.search(/\]\([^\s)]+\)|https?:\/\/\S+|```[^`]+```|\b(?:npm|pnpm|yarn|bun|make|pytest|cargo) \w+/),
    }),
  ];
}

function eligibleFiles(files: Entry[]) {
  return files.filter(({ path }) =>
    !/(?:^|\/)(?:\.|node_modules\/|vendor\/|dist\/|build\/|coverage\/|tests?\/|__tests__\/|fixtures?\/)|\.(?:spec|test)\./i.test(path));
}

export async function readText(snapshot: Snapshot, file: Entry, limit = maxBytes) {
  if (!(file.size >= 0 && file.size <= limit)) throw new IncompleteScanError(`Invalid file size: ${file.path}`);
  const text = await snapshot.read(file);
  if (text === null || new TextEncoder().encode(text).length > limit) {
    throw new IncompleteScanError(`Could not read ${file.path} within the size limit`);
  }
  return text;
}

// Additional AI evidence must not change the baseline sample or its scores.
type ExtraFiles = (remaining: Entry[]) => { matches: Set<Entry>; selected: Set<Entry> };
export async function scanReadiness(snapshot: Snapshot, extraFiles?: ExtraFiles) {
  if (snapshot.truncated) throw new IncompleteScanError("Repository tree is incomplete");
  const files = eligibleFiles(snapshot.files);
  const matched = new Set<Entry>();
  const small = ({ size, path }: Entry) => size <= maxBytes && path.length <= 240;
  function select(matches: Entry[], limit: number) {
    for (const file of matches) matched.add(file);
    return matches.filter(small)
      .sort((a, b) => Number(mcpPath.test(b.path)) - Number(mcpPath.test(a.path)) ||
        a.path.length - b.path.length || (a.path < b.path ? -1 : a.path > b.path ? 1 : 0))
      .slice(0, limit);
  }
  const baseline = new Set([
    ...select(files.filter(({ path }) => candidates.map.test(path)), 3),
    ...select(files.filter(({ path }) => candidates.robots.test(path)), 2),
    ...select(files.filter(({ path }) => candidates.guide.test(path)), 5),
    ...select(files.filter(({ path }) => candidates.source.test(path) && (mcpPath.test(path) || candidates.entry.test(path))), 6),
  ]);
  const selected = [...baseline];
  if (extraFiles) {
    const extra = extraFiles(files.filter((file) => !baseline.has(file) && small(file)));
    for (const file of extra.matches) matched.add(file);
    selected.push(...extra.selected);
  }
  const sources: Source[] = [];
  const evidence: Source[] = [];
  for (let i = 0; i < selected.length; i += 4) {
    const batch = selected.slice(i, i + 4);
    const bodies = await Promise.all(batch.map((file) => readText(snapshot, file)));
    for (const [index, text] of bodies.entries()) {
      if (!text.trim() || text.includes("\0")) continue;
      const file = batch[index];
      const source = { path: file.path, text };
      if (baseline.has(file)) sources.push(source);
      if (extraFiles) evidence.push(source);
    }
  }
  return {
    metrics: metrics(sources), evidence, inspected: selected.length, skipped: matched.size - selected.length,
  };
}
