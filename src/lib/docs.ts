export const guides = [
  { slug: "", group: "Getting started", title: "Overview" },
  { slug: "quickstart", group: "Getting started", title: "Quick start" },
  { slug: "agents", group: "Getting started", title: "Coding agents" },
  { slug: "checks", group: "Testing", title: "Writing checks" },
  { slug: "scenarios", group: "Testing", title: "Prompt scenarios" },
  { slug: "mcp", group: "Testing", title: "Live MCP checks" },
  { slug: "baselines", group: "Testing", title: "Baselines" },
  { slug: "cloud", group: "Integrations", title: "TRACE Cloud & CI", source: "TRACE Cloud and GitHub Actions" },
  { slug: "cli", group: "Reference", title: "CLI commands", source: "Everyday commands" },
  { slug: "node", group: "Reference", title: "Node.js API" },
] as const;

export type Guide = (typeof guides)[number];
export type SearchEntry = { href: string; title: string; page: string; text: string };

export function docsUrl(slug: Guide["slug"]) {
  return slug ? `/docs/${slug}` : "/docs";
}
