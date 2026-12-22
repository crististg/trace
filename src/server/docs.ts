import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { docsUrl, guides, type Guide, type SearchEntry } from "@/lib/docs";

const overview = `Test how agents use your app. Check your repository, verify MCP tool responses, and catch regressions with the TRACE SDK.

## Get started

- [Local quick start](/docs/quickstart) Run your first checks offline with the \`agentexperience\` SDK.
- [TRACE Cloud](/docs/cloud) Connect GitHub and test each push with GitHub Actions.

## Your first test

Check that \`AGENTS.md\` tells agents how to run your tests. Save this example as \`trace.json\` in your repository root and replace \`npm test\` with your command.

\`\`\`json
{
  "version": 1,
  "tests": [{
    "id": "test-command",
    "name": "Document the test command",
    "assert": {
      "kind": "contains",
      "path": "AGENTS.md",
      "text": "npm test"
    }
  }]
}
\`\`\`

Once you’ve [installed the SDK](/docs/quickstart), run the check from the same directory:

\`\`\`sh
npx trace test
\`\`\`

If the command is present, TRACE prints the file and line. If the check fails, the report distinguishes a missing file from a missing command.

## For coding agents

Give your coding agent the [agent guide](/docs/agents) to help it write checks, interpret JSON reports, and rerun failures. The guide also ships with the CLI:

\`\`\`sh
npx trace docs --agent
\`\`\`

## Explore the SDK

- [Writing checks](/docs/checks) — Test files, instructions, and readiness signals.
- [Prompt scenarios](/docs/scenarios) — Score a model’s answer against your own criteria.
- [Live MCP checks](/docs/mcp) — Verify tool responses in an approved sandbox.
- [Baselines](/docs/baselines) — Compare runs and catch changes in CI.`;

// The packaged guides use plain headings. Ignore heading-like lines inside examples.
function splitHeading(markdown: string, level: number) {
  const prefix = `${"#".repeat(level)} `;
  const parts = [{ title: "", lines: [] as string[] }];
  let fenced = false;
  for (const line of markdown.split(/\r?\n/)) {
    if (line.startsWith("```")) fenced = !fenced;
    if (!fenced && line.startsWith(prefix)) parts.push({ title: line.slice(prefix.length), lines: [] });
    else parts[parts.length - 1].lines.push(line);
  }
  return parts.map(({ title, lines }) => ({ title, body: lines.join("\n").trim() }));
}

function article(guide: Guide, chapters: Map<string, string>, agents: string) {
  const title = guide.slug ? guide.title : "TRACE Docs";
  const source = "source" in guide ? guide.source : guide.title;
  const content = guide.slug === "" ? overview : guide.slug === "agents"
    ? agents.replace(/^# .+\r?\n/, "") : chapters.get(source);
  if (!content) throw new Error(`Missing SDK documentation: ${source}`);
  const [intro, ...headings] = splitHeading(content, guide.slug === "agents" || !guide.slug ? 2 : 3);
  const sections = headings.map(({ title, body }) => ({
    title, body, id: title.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/-$/, ""),
  }));
  return { title, intro: intro.body, sections };
}

export async function readDocs(slug: string) {
  const dir = join(process.cwd(), "packages", "sdk");
  const [readme, agents] = await Promise.all(["README.md", "AGENTS.md"].map(file => readFile(join(dir, file), "utf8")));
  const chapters = new Map(splitHeading(readme, 2).map(part => [part.title, part.body]));
  const pages = guides.map(guide => article(guide, chapters, agents));
  const current = guides.findIndex(guide => guide.slug === slug);
  if (current < 0) throw new Error("Unknown documentation page");
  const index: SearchEntry[] = pages.flatMap(({ intro, sections }, i) => {
    const { title, slug } = guides[i];
    const href = docsUrl(slug);
    return [
      { href, title, page: "", text: intro },
      ...sections.map(section => ({
        href: `${href}#${section.id}`, title: section.title, page: title, text: section.body,
      })),
    ];
  });
  return { current, page: pages[current], index, agents };
}
