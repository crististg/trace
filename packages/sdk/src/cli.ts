#!/usr/bin/env node
import { readFile, writeFile } from "node:fs/promises";
import { parseArgs, stripVTControlCharacters } from "node:util";
import { evaluatorVersion, readSuite, runSuite, scanReadiness, validateSuite, type Suite } from "./core.js";
import { localSnapshot } from "./local.js";

const usage = `TRACE · agentexperience ${evaluatorVersion}

Start in your repository root: trace init

  trace init                   Create trace.json from local readiness signals
  trace validate [--json]      Check the suite without calling tools
  trace test [--json]          Test your working files
  trace test --ref HEAD        Test the committed suite and files
  trace docs [--agent]         Read the offline guide or coding-agent instructions

Options for test:
  --ref <commit>               Pin a Git revision without checking it out
  --allow-tool <name>          Approve one sandbox MCP tool; repeat for more
  --json                       Print a machine-readable report

Exit codes: 0 passed · 1 failed checks · 2 could not run`;

async function init() {
  const snapshot = await localSnapshot(process.cwd());
  const { metrics } = await scanReadiness(snapshot);
  const tests: Suite["tests"] = metrics.filter(metric => metric.score > 0).map(metric => ({
    id: `${metric.id}-baseline`,
    name: `Keep ${metric.id} readiness at ${metric.score}% or higher`,
    assert: { kind: "score", category: metric.id, min: metric.score },
  }));
  if (!tests.length) {
    const readme = snapshot.files.find(file => /^readme\.md$/i.test(file.path));
    tests.push(readme ? {
      id: "readme", name: "Keep the project README", assert: { kind: "fileExists", path: readme.path },
    } : {
      id: "agent-instructions", name: "Provide instructions in AGENTS.md",
      assert: { kind: "signal", signal: "instructions.agents" },
    });
  }
  const suite = validateSuite({
    $schema: "./node_modules/agentexperience/schema.json",
    version: 1,
    tests,
  });
  try {
    await writeFile("trace.json", `${JSON.stringify(suite, null, 2)}\n`, { flag: "wx" });
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "EEXIST") throw new Error("trace.json already exists. Run `trace test` or edit the existing suite.");
    throw error;
  }
  console.log(`Created trace.json with ${tests.length} ${tests.length === 1 ? "check" : "checks"}.`);
  for (const test of tests) console.log(`  ${test.name}`);
  console.log("\nNext: run `trace test`, then review and commit trace.json.");
}

async function main([command, ...args]: string[]) {
  if (!command || command === "--help" || command === "-h" || args.includes("--help")) {
    console.log(usage);
    return;
  }
  if (command === "--version" || command === "-v") {
    console.log(evaluatorVersion);
    return;
  }
  if (command === "docs" && (!args.length || (args.length === 1 && args[0] === "--agent"))) {
    const file = args.length ? "AGENTS.md" : "README.md";
    process.stdout.write(await readFile(new URL(`../${file}`, import.meta.url), "utf8"));
    return;
  }
  if (command === "init" && !args.length) return init();
  if (command === "validate") {
    const { values } = parseArgs({ args, options: { json: { type: "boolean" } } });
    const { tests } = await readSuite(await localSnapshot(process.cwd()));
    console.log(values.json ? JSON.stringify({ valid: true, tests: tests.map(test => test.id) })
      : `trace.json is valid · ${tests.length} ${tests.length === 1 ? "check" : "checks"}\nNext: trace test`);
    return;
  }
  if (command !== "test") throw new Error("Unknown command or options. Run `trace --help` for usage.");
  const { values } = parseArgs({
    args,
    options: {
      ref: { type: "string" }, json: { type: "boolean" },
      "allow-tool": { type: "string", multiple: true },
    },
  });
  const snapshot = await localSnapshot(process.cwd(), values.ref);
  const suite = await readSuite(snapshot);
  const allowTools = values["allow-tool"];
  const required = new Set(suite.tests.flatMap(({ assert }) => assert.kind === "mcp" ? [assert.tool] : []));
  const missing = [...required].filter(tool => !allowTools?.includes(tool));
  if (missing.length) throw new Error(`MCP approval required for ${missing.join(", ")}. Review the suite and sandbox first. See \`trace docs\`.`);
  let runner;
  if (allowTools && required.size) {
    const { localMcp } = await import("./mcp.js").catch(() => {
      throw new Error("Install @modelcontextprotocol/sdk@^1.32.3 to run live MCP checks");
    });
    runner = localMcp({ url: process.env.TRACE_MCP_URL ?? "", token: process.env.TRACE_MCP_TOKEN, allowTools });
  }
  const report = await runSuite(suite, snapshot, runner);
  if (values.json) {
    console.log(JSON.stringify(report));
  } else {
    console.log(`TRACE · ${stripVTControlCharacters(values.ref ?? "working files")} · trace.json\n`);
    for (const result of report.results) {
      const location = result.path ? ` (${result.path}${result.line ? `:${result.line}` : ""})` : "";
      console.log(stripVTControlCharacters(`${result.passed ? "PASS" : "FAIL"} ${result.id}: ${result.name}${location}`));
      if (!result.passed) {
        console.log(stripVTControlCharacters(`  Expected: ${result.expected}\n  Observed: ${result.observed}`));
        if (result.expected === "instructions.agents") console.log("  Add a nonempty AGENTS.md with the setup and test commands.");
      }
    }
    const passed = report.results.filter(result => result.passed).length;
    console.log(`\n${passed}/${report.results.length} passed · ${report.metrics.map(m => `${m.id} ${m.score}%`).join(" · ")}`);
  }
  if (!report.passed) process.exitCode = 1;
}

const args = process.argv.slice(2);
main(args).catch((error: unknown) => {
  const message = stripVTControlCharacters(error instanceof Error ? error.message : String(error));
  console.error(args.includes("--json") ? JSON.stringify({ error: message }) : `TRACE: ${message}`);
  process.exitCode = 2;
});
