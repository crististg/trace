#!/usr/bin/env node
import { readFile, writeFile } from "node:fs/promises";
import { parseArgs, stripVTControlCharacters } from "node:util";
import { evaluatorVersion, readSuite, runSuite, scanReadiness, selectTests, validateSuite, type Suite } from "./core.js";
import { baselineCommand, printComparison, printReport, reportsCommand } from "./history.js";
import { localSnapshot } from "./local.js";
import { modelAgent } from "./model.js";
import { readText, type Snapshot } from "./readiness.js";
import { checkBaselineAgent, compareBaseline, loadBaseline, loadReport, saveReport } from "./reports.js";

const usage = `TRACE · agentexperience ${evaluatorVersion}

Start in your repository root: trace init → trace run → trace reports latest

  trace init                   Create trace.json from local readiness signals
  trace validate [--suite <file>] [--json]       Check the suite without calling tools
  trace run                    Run checks and save a local report
  trace test                   Run checks without saving a report
  trace reports                List the 20 newest reports
  trace reports latest|<id> [test-id]   Review a run or one check
  trace baseline set [name] [--from <id>]        Save a reference from a full run
  trace baseline list | show [name]              Inspect saved baselines
  trace baseline compare [name] [--report <id>] Compare a full run (latest by default)
  trace docs [--agent]         Read the offline guide or coding-agent instructions

Options for run and test:
  --suite <file>               Use trace.<name>.json instead of trace.json
  --ref <commit>               Pin a Git revision without checking it out
  --scenario <id>              Focus on a check (repeat or separate IDs with commas)
  --failed                     Rerun failures from the latest saved report
  --agent openrouter|groq      Send selected prompts to this provider
  --context <file>             Include a reviewed documentation file (repeatable)
  --runs 1|3|5                 Use the median prompt score (default: 1)
  --allow-tool <name>          Approve one sandbox MCP tool; repeat for more
  --compare-baseline [name]    Fail on regressions (full trace run only)
  --verbose                    Show check details and readiness evidence
  --json                       Print a machine-readable report

Exit codes: 0 success · 1 failed checks or regressions · 2 could not run`;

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
  console.log("\nNext: run `trace run`, then review and commit trace.json.");
}

async function contextFor(snapshot: Snapshot, paths: string[]) {
  let context = "";
  for (const path of new Set(paths)) {
    if (!/\.(md|mdx|txt|rst)$/i.test(path) || /(?:^|\/)\.|(?:^|[./_-])(?:secrets?|credentials?|tokens?|passwords?)(?:[./_-]|$)/i.test(path)) {
      throw new Error("Choose a non-hidden documentation file (.md, .mdx, .txt or .rst) for --context");
    }
    const file = snapshot.files.find(item => item.path === path);
    if (!file) throw new Error(`Context file not found in snapshot: ${path}`);
    const text = await readText(snapshot, file, 65536);
    if (text.includes("\0")) throw new Error("Expected a text document for --context");
    context += `\n--- ${path} ---\n${text}`;
    if (Buffer.byteLength(context) > 65536) throw new Error("Agent context exceeds 64 KiB");
  }
  return context;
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
    const { values } = parseArgs({ args, options: { json: { type: "boolean" }, suite: { type: "string" } } });
    const filename = values.suite ?? "trace.json";
    const { tests } = await readSuite(await localSnapshot(process.cwd()), filename);
    console.log(values.json ? JSON.stringify({ valid: true, tests: tests.map(test => test.id) })
      : `${filename} is valid · ${tests.length} ${tests.length === 1 ? "check" : "checks"}\nNext: trace test${values.suite ? ` --suite ${filename}` : ""}`);
    return;
  }
  const root = process.cwd();
  if (command === "reports") return reportsCommand(root, args);
  if (command === "baseline") return baselineCommand(root, args);
  if (command !== "test" && command !== "run") throw new Error("Unknown command or options. Run `trace --help` for usage.");
  const { values } = parseArgs({
    args: args.map((arg, i) => arg === "--compare-baseline" && (!args[i + 1] || args[i + 1].startsWith("-"))
      ? "--compare-baseline=default" : arg),
    options: {
      ref: { type: "string" }, json: { type: "boolean" }, verbose: { type: "boolean" }, suite: { type: "string" },
      scenario: { type: "string", multiple: true }, failed: { type: "boolean" },
      agent: { type: "string" }, context: { type: "string", multiple: true }, runs: { type: "string" },
      "compare-baseline": { type: "string" },
      "allow-tool": { type: "string", multiple: true },
    },
  });
  if (values.failed && values.scenario) throw new Error("Choose --failed or --scenario, not both");
  const partial = !!(values.failed || values.scenario);
  const compare = values["compare-baseline"];
  if (compare !== undefined && (command !== "run" || partial)) throw new Error("Baseline comparison requires a full `trace run`");
  const baseline = compare === undefined ? undefined : await loadBaseline(root, compare);
  const filename = values.suite ?? "trace.json";
  const previous = values.failed ? await loadReport(root) : undefined;
  if (previous && (previous.suite ?? "trace.json") !== filename) {
    throw new Error(`Latest report is for ${previous.suite ?? "trace.json"}. Use --suite with the same file.`);
  }
  const ids = previous
    ? previous.results.filter(test => !test.passed).map(test => test.id)
    : values.scenario?.flatMap(group => group.split(",").map(id => id.trim()));
  if (values.failed && !ids?.length) {
    console.log(values.json ? JSON.stringify({ skipped: true, reason: "No failed checks" }) : "No failed checks in the latest report.");
    return;
  }
  const snapshot = await localSnapshot(root, values.ref);
  const suite = selectTests(await readSuite(snapshot, filename), ids);
  const runs = Number(values.runs ?? 1);
  if (runs !== 1 && runs !== 3 && runs !== 5) throw new Error("Use --runs 1, 3 or 5");
  const provider = values.agent;
  if (provider !== undefined && provider !== "openrouter" && provider !== "groq") throw new Error("Use --agent openrouter or --agent groq");
  if (values.context && !provider) throw new Error("--context requires --agent");
  const hasPrompts = suite.tests.some(test => test.assert.kind === "scenario");
  if (hasPrompts && !provider) throw new Error("Review the prompts, then choose --agent openrouter or --agent groq. See `trace docs`.");
  const agent = hasPrompts && provider ? modelAgent({
    provider, model: process.env[`${provider.toUpperCase()}_MODEL`],
    apiKey: process.env[`${provider.toUpperCase()}_API_KEY`] ?? "",
    context: await contextFor(snapshot, values.context ?? []),
  }) : undefined;
  if (baseline) checkBaselineAgent(baseline, agent?.label);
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
  const report = await runSuite(suite, snapshot, { mcp: runner, agent, runs });
  const ref = snapshot.revision ?? "working files";
  const saved = command === "run" ? await saveReport(root, report, {
    ref, partial, suite: filename, ...(agent && { agent: agent.label }),
  }) : undefined;
  const comparison = baseline && saved ? compareBaseline(saved, baseline) : undefined;
  if (values.json) console.log(JSON.stringify({ ...(saved ?? report), comparison }));
  else {
    printReport(saved ?? report, ref, values.verbose, filename);
    if (comparison) printComparison(comparison);
  }
  if (!report.passed || comparison?.regressions.length) process.exitCode = 1;
}

const args = process.argv.slice(2);
main(args).catch((error: unknown) => {
  const message = stripVTControlCharacters(error instanceof Error ? error.message : String(error));
  console.error(args.includes("--json") ? JSON.stringify({ error: message }) : `TRACE: ${message}`);
  process.exitCode = 2;
});
