import { createHash, randomBytes } from "node:crypto";
import { constants } from "node:fs";
import { lstat, mkdir, open, opendir, realpath, rename, unlink } from "node:fs/promises";
import { join } from "node:path";
import { evaluatorVersion, signals, type SuiteReport } from "./core.js";

type Meta = { ref: string; agent?: string; suite?: string; partial: boolean };
export type SavedReport = SuiteReport & Meta & { id: string; createdAt: string; evaluator: string };
export type Baseline = {
  reportId: string;
  agentHash?: string;
  results: { id: string; passed: boolean; score?: number }[];
  metrics: { id: string; score: number; signals: string[] }[];
};

const maxBytes = 256 * 1024;
const reportId = /^\d{16}-[a-f0-9]{16}$/;
const identifier = /^[a-zA-Z0-9][a-zA-Z0-9_-]{0,63}$/;
const knownSignals = new Set<string>(signals);
const categories = new Set(signals.map(signal => signal.split(".")[0]));

function check(ok: unknown, message = "Invalid TRACE report or baseline"): asserts ok {
  if (!ok) throw new Error(message);
}

function fields(value: unknown, allowed: string[]): asserts value is Record<string, unknown> {
  check(value && typeof value === "object" && !Array.isArray(value) &&
    Object.keys(value).every(key => allowed.includes(key)));
}

function text(value: unknown): value is string {
  return typeof value === "string" && !!value.trim() && !/\p{Cc}/u.test(value);
}

function score(value: unknown) {
  return typeof value === "number" && value >= 0 && value <= 100;
}

function count(value: unknown, min = 0) {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= min;
}

function rows(value: unknown, max: number, min = 1): unknown[] {
  check(Array.isArray(value) && value.length >= min && value.length <= max);
  return value;
}

function validate(value: unknown, compact: true): asserts value is Baseline;
function validate(value: unknown, compact: false): asserts value is SavedReport;
function validate(value: unknown, compact: boolean) {
  fields(value, compact ? ["reportId", "agentHash", "results", "metrics"] :
    ["id", "createdAt", "evaluator", "ref", "agent", "suite", "partial", "passed", "inspected", "skipped", "results", "metrics"]);
  if (compact) {
    check(text(value.reportId) && reportId.test(value.reportId));
    check(value.agentHash === undefined || (text(value.agentHash) && /^[a-f0-9]{64}$/.test(value.agentHash)));
  } else {
    check(text(value.id) && reportId.test(value.id) &&
      value.createdAt === new Date(Number(value.id.slice(0, 16)) / 1000).toISOString());
    check(text(value.evaluator) && text(value.ref) && (value.agent === undefined || text(value.agent)));
    check(value.suite === undefined || (text(value.suite) && /^trace(?:\.[\w-]{1,64})?\.json$/.test(value.suite)));
    check(typeof value.partial === "boolean" && count(value.inspected) && count(value.skipped));
  }
  const ids = new Set<string>();
  let passed = true;
  for (const test of rows(value.results, 20)) {
    fields(test, compact ? ["id", "passed", "score"] :
      ["id", "passed", "score", "name", "expected", "observed", "path", "line", "attempts", "checks"]);
    check(text(test.id) && identifier.test(test.id) && !ids.has(test.id));
    ids.add(test.id);
    check(typeof test.passed === "boolean" && (test.score === undefined || score(test.score)));
    passed &&= test.passed;
    if (!compact) {
      check(text(test.name) && text(test.expected) && text(test.observed));
      check((test.path === undefined || text(test.path)) && (test.line === undefined || count(test.line, 1)));
      if (test.attempts !== undefined) {
        const attempts = rows(test.attempts, 5);
        check(attempts.length % 2 === 1 && attempts.every(score));
      }
      if (test.checks !== undefined) {
        for (const item of rows(test.checks, 10)) {
          fields(item, ["check", "passed"]);
          check(text(item.check) && typeof item.passed === "boolean");
        }
      }
    }
  }
  if (!compact) check(value.passed === passed);
  const remaining = new Set(categories);
  for (const metric of rows(value.metrics, categories.size, categories.size)) {
    fields(metric, ["id", "score", compact ? "signals" : "checks"]);
    check(text(metric.id) && remaining.delete(metric.id) && score(metric.score));
    const seen = new Set<string>();
    for (const item of compact ? rows(metric.signals, 3, 0) : rows(metric.checks, 3, 3)) {
      let id = item;
      if (!compact) {
        fields(item, ["id", "path", "line"]);
        check((item.path === null || text(item.path)) && (item.line === undefined || count(item.line, 1)));
        id = item.id;
      }
      check(text(id) && knownSignals.has(`${metric.id}.${id}`) && !seen.has(id));
      seen.add(id);
    }
  }
}

type Store = "reports" | "baselines";

function filename(store: Store, name: string) {
  if (store === "reports") check(text(name) && reportId.test(name), "Invalid report ID");
  else check(text(name) && identifier.test(name) && !/^(con|prn|aux|nul|com\d|lpt\d)$/i.test(name), "Invalid baseline name");
  return `${name}.json`;
}

function inspect(path: string) {
  return lstat(path).catch(error => {
    if (error.code !== "ENOENT") throw error;
    return undefined;
  });
}

async function directory(root: string, store: Store, create = false) {
  let dir = await realpath(root);
  for (const part of [".trace", store]) {
    dir = join(dir, part);
    if (create) {
      await mkdir(dir, { mode: part === "reports" ? 0o700 : 0o755 }).catch(error => {
        if (error.code !== "EEXIST") throw error;
      });
    }
    const stat = await inspect(dir);
    if (!stat) return;
    check(stat.isDirectory(), `Expected a directory, not a link or file: ${part}`);
  }
  return dir;
}

async function read(path: string) {
  const stat = await inspect(path);
  if (!stat) return;
  check(stat.isFile() && stat.size <= maxBytes, "Expected a regular TRACE file up to 256 KiB");
  const file = await open(path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
  try {
    const current = await file.stat();
    check(current.isFile() && current.dev === stat.dev && current.ino === stat.ino);
    const bytes = Buffer.alloc(stat.size + 1);
    const { bytesRead } = await file.read(bytes);
    check(bytesRead === stat.size);
    return new TextDecoder("utf8", { fatal: true }).decode(bytes.subarray(0, bytesRead));
  } finally {
    await file.close();
  }
}

async function write(path: string, data: string, mode = 0o600) {
  check(Buffer.byteLength(data) <= maxBytes, "TRACE file exceeds 256 KiB");
  const stat = await inspect(path);
  check(!stat || stat.isFile(), "Refusing to replace a link or non-file");
  const tmp = `${path}.${randomBytes(12).toString("hex")}.tmp`;
  const file = await open(tmp, "wx", mode);
  try {
    try { await file.writeFile(data); } finally { await file.close(); }
    await rename(tmp, path);
  } catch (error) {
    await unlink(tmp).catch(() => {});
    throw error;
  }
}

async function load(root: string, store: Store, name: string): Promise<unknown> {
  const file = filename(store, name);
  const dir = await directory(root, store);
  const data = dir && await read(join(dir, file));
  check(data !== undefined, `No saved ${store === "reports" ? "report" : "baseline"} named ${name}`);
  try { return JSON.parse(data); } catch { throw new Error(`Invalid JSON in ${file}`); }
}

async function names(root: string, store: Store) {
  const dir = await directory(root, store);
  const result: string[] = [];
  if (!dir) return result;
  let entries = 0;
  for await (const entry of await opendir(dir)) {
    check(++entries <= 10_000, `Too many entries in .trace/${store}`);
    if (!entry.name.endsWith(".json")) continue;
    const name = entry.name.slice(0, -5);
    filename(store, name);
    check(entry.isFile(), "Expected a regular TRACE file");
    result.push(name);
  }
  return result.sort();
}

export async function saveReport(root: string, report: SuiteReport, meta: Meta): Promise<SavedReport> {
  // Sort by capture time, including runs within the same millisecond.
  const micros = Math.floor((performance.timeOrigin + performance.now()) * 1000);
  const saved = {
    ...report, ...meta, evaluator: evaluatorVersion, createdAt: new Date(micros / 1000).toISOString(),
    id: `${micros}-${randomBytes(8).toString("hex")}`,
  };
  validate(saved, false);
  const dir = await directory(root, "reports", true);
  check(dir);
  const ignore = join(dir, ".gitignore");
  const rules = await read(ignore);
  if (rules === undefined) await write(ignore, "*\n");
  else check(/^\*(?:\r?\n)?$/.test(rules), "Expected * in .trace/reports/.gitignore");
  await write(join(dir, filename("reports", saved.id)), `${JSON.stringify(saved)}\n`);
  return saved;
}

export async function loadReport(root: string, id = "latest"): Promise<SavedReport> {
  if (id === "latest") {
    const latest = (await names(root, "reports")).pop();
    check(latest, "No saved reports");
    id = latest;
  }
  const report = await load(root, "reports", id);
  validate(report, false);
  check(report.id === id, "Report ID does not match filename");
  return report;
}

export async function listReports(root: string, limit = 20): Promise<SavedReport[]> {
  check(count(limit, 1) && limit <= 100, "Report limit must be 1–100");
  const ids = (await names(root, "reports")).reverse().slice(0, limit);
  return Promise.all(ids.map(id => loadReport(root, id)));
}

function agentHash(agent?: string) {
  return agent === undefined ? undefined : createHash("sha256").update(agent).digest("hex");
}

export function checkBaselineAgent(baseline: Baseline, agent?: string) {
  check(agentHash(agent) === baseline.agentHash, "Agent identity changed; choose a matching baseline");
}

function summarize(report: SavedReport): Baseline {
  check(report.partial === false, "Cannot baseline or compare a partial report. Run the full suite.");
  return {
    reportId: report.id,
    ...(report.agent === undefined ? {} : { agentHash: agentHash(report.agent) }),
    results: report.results.map(({ id, passed, score }) => ({ id, passed, ...(score === undefined ? {} : { score }) })),
    metrics: report.metrics.map(({ id, score, checks }) => ({
      id, score, signals: checks.filter(check => check.path).map(check => check.id),
    })),
  };
}

export async function setBaseline(root: string, report: SavedReport, name = "default"): Promise<void> {
  const file = filename("baselines", name);
  const baseline = summarize(report);
  validate(baseline, true);
  const dir = await directory(root, "baselines", true);
  check(dir);
  await write(join(dir, file), `${JSON.stringify(baseline, null, 2)}\n`, 0o644);
}

export async function loadBaseline(root: string, name = "default"): Promise<Baseline> {
  const baseline = await load(root, "baselines", name);
  validate(baseline, true);
  return baseline;
}

export async function listBaselines(root: string): Promise<string[]> {
  return names(root, "baselines");
}

export function compareBaseline(report: SavedReport, baseline: Baseline) {
  const current = summarize(report);
  checkBaselineAgent(baseline, report.agent);
  const regressions: string[] = [];
  const improvements: string[] = [];
  function compareScore(id: string, before?: number, after?: number) {
    if (before === undefined || before === after) return;
    if (after === undefined) regressions.push(`${id}: missing score`);
    else (before > after ? regressions : improvements).push(`${id}: ${before}% → ${after}%`);
  }
  for (const metric of baseline.metrics) {
    const next = current.metrics.find(item => item.id === metric.id);
    compareScore(metric.id, metric.score, next?.score);
    for (const id of metric.signals) {
      if (!next?.signals.includes(id)) regressions.push(`${metric.id}.${id}: lost signal`);
    }
    for (const id of next?.signals ?? []) {
      if (!metric.signals.includes(id)) improvements.push(`${metric.id}.${id}: gained signal`);
    }
  }
  for (const test of baseline.results) {
    const next = current.results.find(item => item.id === test.id);
    if (!next) {
      regressions.push(`${test.id}: missing test`);
      continue;
    }
    compareScore(test.id, test.score, next.score);
    if (test.passed && !next.passed) regressions.push(`${test.id}: passed → failed`);
    if (!test.passed && next.passed) improvements.push(`${test.id}: failed → passed`);
  }
  return { regressions, improvements };
}
