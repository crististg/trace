import { docsUrl, guides } from "./docs";

describe("docsUrl", () => {
  it("returns the docs index for the overview slug", () => {
    expect(docsUrl("")).toBe("/docs");
  });

  it("returns a nested path for a guide slug", () => {
    expect(docsUrl("quickstart")).toBe("/docs/quickstart");
  });

  it("covers every published guide", () => {
    expect(guides.map((guide) => docsUrl(guide.slug))).toEqual([
      "/docs",
      "/docs/quickstart",
      "/docs/agents",
      "/docs/checks",
      "/docs/scenarios",
      "/docs/mcp",
      "/docs/baselines",
      "/docs/cloud",
      "/docs/cli",
      "/docs/node",
    ]);
  });
});
