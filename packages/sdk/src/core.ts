import { IncompleteScanError, readText, scanReadiness, type Metric, type Snapshot } from "./readiness.js";
import { evaluateScenario, parseScenario, type Agent, type Scenario } from "./scenarios.js";

export { IncompleteScanError, scanReadiness, type Entry, type Metric, type Snapshot } from "./readiness.js";
export { type Agent, type Scenario } from "./scenarios.js";
export const evaluatorVersion = "0.1.0";
export const signals = [
  "mcp.sdk", "mcp.tools", "mcp.schema", "sitemap.map", "sitemap.locations",
  "sitemap.discovery", "instructions.agents", "instructions.guide", "instructions.examples",
] as const;

type Scalar = string | number | boolean | null;
type Json = Scalar | Json[] | { [key: string]: Json };
export type McpAssertion = {
  kind: "mcp";
  tool: string;
  arguments: Record<string, Json>;
  expect: { textContains: string } | { path: string[]; equals: Scalar };
};
export type McpOutcome = "matched" | "mismatch" | "missing" | "tool-error";
export type McpRunner = (checks: McpAssertion[]) => Promise<McpOutcome[]>;
export class McpExecutionError extends Error {}

export type Assertion =
  | Scenario
  | McpAssertion
  | { kind: "fileExists"; path: string }
  | { kind: "contains"; path: string; text: string }
  | { kind: "signal"; signal: typeof signals[number] }
  | { kind: "score"; category: Metric["id"]; min: number };
export type Suite = {
  $schema?: string;
  version: 1;
  tests: { id: string; name: string; assert: Assertion }[];
};
export type TestResult = {
  id: string; name: string; passed: boolean;
  expected: string; observed: string; path?: string; line?: number;
  score?: number;
  attempts?: number[];
  checks?: { check: string; passed: boolean }[];
};
export type SuiteReport = {
  passed: boolean; results: TestResult[]; metrics: Metric[]; inspected: number; skipped: number;
};

export class InvalidSuiteError extends Error {}
const suiteLimit = 64 * 1024;

function check(condition: unknown, message: string): asserts condition {
  if (!condition) throw new InvalidSuiteError(message);
}
function object(value: unknown, location: string): asserts value is Record<string, unknown> {
  check(value !== null && typeof value === "object" && !Array.isArray(value), `Expected object at ${location}`);
}
function keys(value: object, allowed: string[], location: string) {
  for (const key of Object.keys(value)) check(allowed.includes(key), `Unknown field ${location}.${key}`);
}
function label(value: unknown, limit: number): value is string {
  return typeof value === "string" && !!value.trim() && value.length <= limit && !/\p{Cc}/u.test(value);
}
function scalar(value: unknown): value is Scalar {
  return value === null || typeof value === "string" || typeof value === "boolean" ||
    (typeof value === "number" && Number.isFinite(value));
}
function jsonValue(value: unknown, depth = 0): value is Json {
  if (depth > 8) return false;
  if (scalar(value)) return true;
  if (Array.isArray(value)) return value.every(child => jsonValue(child, depth + 1));
  return typeof value === "object" && value !== null && Object.getPrototypeOf(value) === Object.prototype &&
    Object.entries(value).every(([key, child]) => key !== "__proto__" && jsonValue(child, depth + 1));
}

function parseAssertion(value: unknown, location: string): Assertion {
  object(value, location);
  const { kind, path, text, category, min, signal } = value;
  switch (kind) {
    case "scenario":
      try {
        return parseScenario(value);
      } catch (error) {
        throw new InvalidSuiteError(`${location}: ${error instanceof Error ? error.message : "Invalid scenario"}`);
      }
    case "mcp": {
      keys(value, ["kind", "tool", "arguments", "expect"], location);
      const { tool, arguments: args, expect } = value;
      check(typeof tool === "string" && /^[a-zA-Z0-9_.-]{1,128}$/.test(tool), `Invalid tool at ${location}`);
      object(args, `${location}.arguments`);
      check(jsonValue(args) && JSON.stringify(args).length <= 4096, `Invalid or oversized arguments at ${location}`);
      object(expect, `${location}.expect`);
      if ("textContains" in expect) {
        keys(expect, ["textContains"], `${location}.expect`);
        check(label(expect.textContains, 500), `Invalid text expectation at ${location}`);
        return { kind, tool, arguments: args, expect: { textContains: expect.textContains } };
      }
      keys(expect, ["path", "equals"], `${location}.expect`);
      check(Array.isArray(expect.path) && expect.path.length > 0 && expect.path.length <= 8 &&
        expect.path.every(part => label(part, 128)) && scalar(expect.equals) &&
        (typeof expect.equals !== "string" || expect.equals.length <= 500), `Invalid structured expectation at ${location}`);
      return { kind, tool, arguments: args, expect: { path: expect.path, equals: expect.equals } };
    }
    case "contains":
    case "fileExists":
      check(label(path, 240) && !/[\\:]/.test(path) &&
        path.split("/").every((part) => part && !/^(\.{1,2}|\.git)$/i.test(part)), `Invalid relative path at ${location}`);
      if (kind === "fileExists") {
        keys(value, ["kind", "path"], location);
        return { kind, path };
      }
      keys(value, ["kind", "path", "text"], location);
      check(label(text, 500), `Expected a single literal at ${location}.text`);
      return { kind, path, text };
    case "signal": {
      keys(value, ["kind", "signal"], location);
      const known = signals.find((id) => id === signal);
      check(known, `Unknown signal at ${location}`);
      return { kind, signal: known };
    }
    case "score":
      keys(value, ["kind", "category", "min"], location);
      check(category === "mcp" || category === "instructions" || category === "sitemap", `Invalid category at ${location}`);
      check(typeof min === "number" && Number.isInteger(min) && min >= 0 && min <= 100, `Invalid score at ${location}`);
      return { kind, category, min };
    default:
      throw new InvalidSuiteError(`Unknown assertion at ${location}`);
  }
}

export function validateSuite(value: unknown): Suite {
  object(value, "suite");
  keys(value, ["version", "tests", "$schema"], "suite");
  check(value.version === 1, "Expected suite version 1");
  const { $schema, tests } = value;
  check($schema === undefined || label($schema, 240), "Invalid $schema");
  check(Array.isArray(tests) && tests.length > 0 && tests.length <= 20, "Expected 1–20 tests");
  const ids = new Set<string>();
  let liveCalls = 0;
  return {
    ...($schema ? { $schema } : {}), version: 1,
    tests: Array.from(tests, (item: unknown, i) => {
      const location = `tests[${i}]`;
      object(item, location);
      keys(item, ["id", "name", "assert"], location);
      const { id, name } = item;
      check(typeof id === "string" && /^[a-zA-Z0-9][a-zA-Z0-9_-]{0,63}$/.test(id) && !ids.has(id),
        `Invalid or duplicate id at ${location}`);
      ids.add(id);
      check(label(name, 120), `Invalid name at ${location}`);
      const assert = parseAssertion(item.assert, `${location}.assert`);
      if (assert.kind === "mcp") check(++liveCalls <= 8, "At most eight live MCP checks per suite");
      return { id, name, assert };
    }),
  };
}

export function defineSuite(suite: Suite): Suite {
  return validateSuite(suite);
}

export async function readSuite(snapshot: Snapshot, filename = "trace.json"): Promise<Suite> {
  if (snapshot.truncated) throw new IncompleteScanError("Repository tree is incomplete");
  check(/^trace(?:\.[\w-]{1,64})?\.json$/.test(filename), "Use a root-level trace.json or trace.<name>.json suite");
  const file = snapshot.files.find(({ path }) => path === filename);
  check(file, filename === "trace.json" ? "Missing trace.json at repository root. Run `trace init` to create one and commit it before using --ref."
    : `Missing ${filename} at repository root.`);
  const text = await readText(snapshot, file, suiteLimit);
  try {
    return validateSuite(JSON.parse(text));
  } catch (error) {
    if (error instanceof SyntaxError) {
      const location = error.message.match(/line \d+ column \d+/)?.[0];
      throw new InvalidSuiteError(`Invalid JSON in ${filename}${location ? ` at ${location}` : ""}. Check quotes, commas and brackets.`);
    }
    throw error;
  }
}

/** Filter by stable IDs only after validating the entire suite. Never silently drop unknown IDs. */
export function selectTests(suite: Suite, ids?: readonly string[]): Suite {
  const validated = validateSuite(suite);
  if (ids === undefined) return validated;
  const requested = new Set(ids);
  check(requested.size > 0, "No tests selected");
  const tests = validated.tests.filter(test => requested.has(test.id));
  const unknown = [...requested].filter(id => !tests.some(test => test.id === id));
  check(!unknown.length, `Unknown test ID: ${unknown.join(", ")}. Run \`trace validate --json\` to list IDs.`);
  return { ...validated, tests };
}

export type ExecutionOptions = {
  mcp?: McpRunner;
  agent?: Agent;
  /** Number of independent agent answers per prompt. Static and MCP checks always run once. */
  runs?: 1 | 3 | 5;
  scenarios?: readonly string[];
};

export async function runSuite(suite: Suite, snapshot: Snapshot, options: McpRunner | ExecutionOptions = {}): Promise<SuiteReport> {
  // Keep the original third-argument MCP callback compatible.
  const { mcp: runMcp, agent, runs = 1, scenarios } = typeof options === "function" ? { mcp: options } : options;
  const { tests } = selectTests(suite, scenarios);
  const prompts = tests.filter(test => test.assert.kind === "scenario");
  check([1, 3, 5].includes(runs), "Use 1, 3 or 5 runs");
  check(runs === 1 || prompts.length, "Repeated runs require a prompt scenario");
  check(!prompts.length || typeof agent === "function", "Prompt scenarios need an explicit agent. Review the prompts before choosing --agent.");
  const checks = tests.flatMap(({ assert }) => assert.kind === "mcp" ? [assert] : []);
  if (checks.length && !runMcp) throw new McpExecutionError("Live MCP checks require explicit tool approval");
  const files = new Map(snapshot.files.map((file) => [file.path, file]));
  // A guide may be selected by both a signal and a custom assertion. Read it
  // once so they see the same text, even in a changing working directory.
  const documents = new Map<string, Promise<string | null>>();
  const cached: Snapshot = {
    files: snapshot.files, truncated: snapshot.truncated,
    read(file) {
      const pending = documents.get(file.path) ?? snapshot.read(file);
      documents.set(file.path, pending);
      return pending;
    },
  };
  const { metrics, inspected, skipped } = await scanReadiness(cached);
  const paths = new Set(tests.flatMap(({ assert }) => assert.kind === "contains" ? [assert.path] : []));
  const targets = [...paths].flatMap(path => files.get(path) ?? []);
  const literals = new Map<string, string>();
  for (let i = 0; i < targets.length; i += 4) {
    await Promise.all(targets.slice(i, i + 4).map(async file => {
      const text = await readText(cached, file);
      if (text.includes("\0")) throw new IncompleteScanError(`Expected a text file: ${file.path}`);
      literals.set(file.path, text);
    }));
  }
  // Finish all static reads before making any external calls.
  const outcomes = checks.length && runMcp ? await runMcp(checks) : [];
  if (outcomes.length !== checks.length) throw new McpExecutionError("Incomplete MCP run");
  let next = 0;
  const results: TestResult[] = [];
  for (const { id, name, assert } of tests) {
    if (assert.kind === "scenario") {
      const result = await evaluateScenario(id, assert, agent!, runs);
      results.push({ id, name, ...result });
    } else if (assert.kind === "mcp") {
      const outcome = outcomes[next++];
      const target = "textContains" in assert.expect ? "text contains the expected literal"
        : `structured field ${JSON.stringify(assert.expect.path)} equals the expected value`;
      results.push({ id, name, passed: outcome === "matched", expected: `${assert.tool}: ${target}`, observed: outcome });
    } else if (assert.kind === "score") {
      const { score } = metrics.find((metric) => metric.id === assert.category)!;
      results.push({ id, name, passed: score >= assert.min,
        expected: `${assert.category} ≥ ${assert.min}%`, observed: `${score}%` });
    } else if (assert.kind === "signal") {
      const [category, key] = assert.signal.split(".");
      const check = metrics.find((metric) => metric.id === category)!.checks.find((item) => item.id === key)!;
      results.push({ id, name, passed: !!check.path, expected: assert.signal,
        observed: check.path ? "Detected" : "Not detected in sample",
        ...(check.path ? { path: check.path, line: check.line } : {}) });
    } else {
      const { path } = assert;
      const file = files.get(path);
      const expected = assert.kind === "contains" ? `${path} contains ${JSON.stringify(assert.text)}` : `${path} exists`;
      if (!file || assert.kind === "fileExists") {
        results.push({ id, name, expected, passed: !!file, observed: file ? "Found" : "Missing", ...(file && { path }) });
        continue;
      }
      const text = literals.get(path)!;
      const index = text.indexOf(assert.text);
      results.push({ id, name, expected, passed: index >= 0, observed: index >= 0 ? "Found" : "Literal not found", path,
        ...(index >= 0 && { line: text.slice(0, index).split(/\r\n?|\n/).length }) });
    }
  }
  return { passed: results.every((result) => result.passed), results, metrics, inspected, skipped };
}
