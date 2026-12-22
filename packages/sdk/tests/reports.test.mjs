import assert from "node:assert/strict";
import { mkdir, mkdtemp, readFile, readdir, rm, stat, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { evaluatorVersion, runSuite } from "../dist/core.js";
import {
  compareBaseline, listBaselines, listReports, loadBaseline, loadReport, saveReport, setBaseline,
} from "../dist/reports.js";

const meta = { ref: "private-ref", agent: "private-agent", partial: false };

async function project(t) {
  const root = await mkdtemp(join(tmpdir(), "trace-reports-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  return root;
}

async function suite(path = "AGENTS.md") {
  const report = await runSuite({ version: 1, tests: [
    { id: "guide", name: "private-name", assert: { kind: "contains", path: "AGENTS.md", text: "private-text" } },
    { id: "file", name: "File", assert: { kind: "fileExists", path: "AGENTS.md" } },
  ] }, { files: [{ path, size: 12 }], read: async () => "private-text" });
  report.results.push({
    id: "answer", name: "Answer", passed: true, expected: "≥ 60%", observed: "private-result",
    score: 90, attempts: [80, 90, 100], checks: [{ check: "private-label", passed: true }],
  });
  return report;
}

test("private history is newest first and supports stable IDs, latest and limits", async t => {
  const root = await project(t);
  assert.deepEqual(await listReports(root), []);
  assert.deepEqual(await listBaselines(root), []);
  await assert.rejects(loadReport(root), /No saved reports/);
  await assert.rejects(loadBaseline(root), /baseline/);
  assert.deepEqual(await readdir(root), []);
  const first = await saveReport(root, await suite(), meta);
  const second = await saveReport(root, await suite("llms.txt"), { ref: "HEAD", partial: true });
  assert.equal(first.evaluator, evaluatorVersion);
  assert.notEqual(first.id, second.id);
  assert.deepEqual(await loadReport(root, first.id), first);
  assert.deepEqual(await loadReport(root), second);
  assert.deepEqual(await loadReport(root, "latest"), second);
  assert.deepEqual(await listReports(root), [second, first]);
  assert.deepEqual(await listReports(root, 1), [second]);
  for (const limit of [0, 1.5, 101]) await assert.rejects(listReports(root, limit), /limit/);
  const dir = join(root, ".trace", "reports");
  assert.equal(await readFile(join(dir, ".gitignore"), "utf8"), "*\n");
  if (process.platform !== "win32") {
    assert.equal((await stat(dir)).mode & 0o077, 0);
    assert.equal((await stat(join(dir, `${first.id}.json`))).mode & 0o077, 0);
  }
});

test("named baselines are independent of private reports and exclude evidence and agent labels", async t => {
  const root = await project(t);
  const report = await saveReport(root, await suite(), meta);
  await setBaseline(root, report, "v1");
  await setBaseline(root, report);
  assert.deepEqual(await listBaselines(root), ["default", "v1"]);
  await rm(join(root, ".trace", "reports"), { recursive: true });
  const baseline = await loadBaseline(root);
  assert.deepEqual(baseline, await loadBaseline(root, "v1"));
  assert.equal(baseline.reportId, report.id);
  assert.doesNotMatch(JSON.stringify(baseline), /private-|AGENTS\.md|expected|observed|arguments|attempts/);
  assert.deepEqual(compareBaseline(report, baseline), { regressions: [], improvements: [] });
  const partial = { ...report, partial: true };
  await assert.rejects(setBaseline(root, partial), /partial/);
  assert.throws(() => compareBaseline(partial, baseline), /partial/);
  for (const agent of [undefined, "different"]) {
    assert.throws(() => compareBaseline({ ...report, agent }, baseline), /agent/i);
  }
  assert.deepEqual(await loadBaseline(root), baseline);
});

test("equal-score signal swaps, missing IDs, pass flips and weighted scores are independent", async t => {
  const root = await project(t);
  const first = await saveReport(root, await suite(), meta);
  await setBaseline(root, first);
  const baseline = await loadBaseline(root);
  const changed = await suite("llms.txt");
  changed.results.splice(1, 1);
  changed.results[1].score = 80;
  changed.results.reverse();
  const next = await saveReport(root, changed, meta);
  const diff = compareBaseline(next, baseline);
  assert.deepEqual(diff.regressions, [
    "instructions.agents: lost signal", "guide: passed → failed", "file: missing test", "answer: 90% → 80%",
  ]);
  assert.deepEqual(diff.improvements, ["instructions.guide: gained signal"]);
  await setBaseline(root, next);
  const updated = await loadBaseline(root);
  assert.deepEqual(compareBaseline(first, updated).improvements, [
    "instructions.agents: gained signal", "answer: 80% → 90%", "guide: failed → passed",
  ]);
  const empty = await saveReport(root, await suite("README.md"), meta);
  assert.ok(compareBaseline(empty, baseline).regressions.includes("instructions: 33% → 0%"));
});

test("untrusted names, JSON, large files and unsafe ignore rules fail closed", async t => {
  const root = await project(t);
  const report = await saveReport(root, await suite(), meta);
  for (const name of ["../outside", ".", "a/b", "a\\b", "", "x".repeat(65)]) {
    await assert.rejects(loadReport(root, name), /Invalid/);
    await assert.rejects(setBaseline(root, report, name), /Invalid/);
    await assert.rejects(loadBaseline(root, name), /Invalid/);
  }
  const dir = join(root, ".trace", "reports");
  await writeFile(join(dir, ".gitignore"), " *\n");
  await assert.rejects(saveReport(root, await suite(), meta), /gitignore/);
  const file = join(dir, `${report.id}.json`);
  await writeFile(file, JSON.stringify({ ...report, results: [{ ...report.results[0], score: 101 }] }));
  await assert.rejects(loadReport(root), /Invalid/);
  await writeFile(file, Buffer.alloc(256 * 1024 + 1));
  await assert.rejects(listReports(root), /256 KiB/);
  await setBaseline(root, report);
  const baseline = await loadBaseline(root);
  const path = join(root, ".trace", "baselines", "default.json");
  for (const body of ["{", "null", JSON.stringify({ ...baseline, results: [baseline.results[0], baseline.results[0]] }),
    JSON.stringify({ ...baseline, metrics: [] }), JSON.stringify({ ...baseline, arguments: {} })]) {
    await writeFile(path, body);
    await assert.rejects(loadBaseline(root), /Invalid/);
  }
});

test("links cannot redirect reads, private writes or baseline replacement", { skip: process.platform === "win32" }, async t => {
  const root = await project(t);
  const outside = await project(t);
  const trace = join(root, ".trace");
  const input = await suite();
  await symlink(outside, trace);
  await assert.rejects(saveReport(root, input, meta));
  await assert.rejects(listBaselines(root));
  assert.deepEqual(await readdir(outside), []);
  await rm(trace);
  const report = await saveReport(root, input, meta);
  const dir = join(trace, "baselines");
  await symlink(outside, dir);
  await assert.rejects(setBaseline(root, report));
  await rm(dir);
  await mkdir(dir);
  const target = join(outside, "target");
  await writeFile(target, "untouched");
  await symlink(target, join(dir, "default.json"));
  await assert.rejects(setBaseline(root, report));
  await assert.rejects(loadBaseline(root), /regular/);
  const ignore = join(trace, "reports", ".gitignore");
  await rm(ignore);
  await symlink(target, ignore);
  await assert.rejects(saveReport(root, input, meta));
  assert.equal(await readFile(target, "utf8"), "untouched");
});
