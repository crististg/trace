import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { mkdir, mkdtemp, readFile, rename, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { localSnapshot } from "../dist/index.js";

const cli = fileURLToPath(new URL("../dist/cli.js", import.meta.url));
const env = Object.fromEntries(Object.entries(process.env).filter(([key]) => !key.startsWith("GIT_")));

async function project(t) {
  const dir = await mkdtemp(join(tmpdir(), "trace-sdk-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const root = join(dir, "project with spaces");
  await mkdir(root);
  return root;
}

function git(cwd, ...args) {
  execFileSync("git", [
    "-c", "user.name=TRACE tests", "-c", "user.email=fixture@example.invalid",
    "-c", "commit.gpgSign=false", "-c", "core.autocrlf=false", ...args,
  ], { cwd, env });
}

function trace(cwd, status, ...args) {
  const result = spawnSync(process.execPath, [cli, ...args], { cwd, encoding: "utf8", env });
  assert.ifError(result.error);
  assert.equal(result.status, status, `${result.stderr}\n${result.stdout}`);
  return result;
}

test("init is exclusive; validate checks the suite, not its assertions", async t => {
  const root = await project(t);
  const config = join(root, "trace.json");
  trace(root, 2, "validate");
  trace(root, 0, "init");
  assert.equal(JSON.parse(await readFile(config, "utf8")).$schema, "./node_modules/agentexperience/schema.json");
  trace(root, 0, "validate");
  const { stdout } = trace(root, 1, "test");
  assert.match(stdout, /FAIL/);
  assert.match(stdout, /Expected: instructions\.agents/);
  assert.equal(JSON.parse(trace(root, 1, "test", "--json").stdout).passed, false);
  await writeFile(join(root, "AGENTS.md"), "Run npm test\n");
  assert.match(trace(root, 0, "test").stdout, /AGENTS\.md:1/);
  await writeFile(config, "not JSON");
  trace(root, 2, "init");
  assert.equal(await readFile(config, "utf8"), "not JSON");
  trace(root, 2, "validate");
  assert.equal(trace(root, 2, "test", "--json").stdout, "");
  await writeFile(config, '{"version":1,"tests":[]}');
  trace(root, 2, "validate");
});

test("usage errors return 2 without creating a suite", async t => {
  const root = await project(t);
  trace(root, 0, "--help");
  trace(root, 2, "init", "--force");
  trace(root, 2, "test", "--ref");
  trace(root, 2, "test", "--unknown");
  trace(root, 2, "run");
  assert.deepEqual((await localSnapshot(root)).files, []);
});

test("init uses observed scores; agents get parseable diagnostics and stable test IDs", async t => {
  const root = await project(t);
  assert.match(trace(root, 0).stdout, /trace init/);
  assert.match(JSON.parse(trace(root, 2, "validate", "--json").stderr).error, /trace init/);
  await writeFile(join(root, "AGENTS.md"), "Run npm test\n");
  assert.match(trace(root, 0, "init").stdout, /67%/);
  assert.deepEqual(JSON.parse(trace(root, 0, "validate", "--json").stdout),
    { valid: true, tests: ["instructions-baseline"] });
  trace(root, 0, "test");
  await writeFile(join(root, "AGENTS.md"), "# Guide");
  assert.match(trace(root, 1, "test").stdout, /Observed: 33%/);
  trace(root, 2, "init");
  trace(root, 1, "test");
});

test("init uses the existing README when no readiness signals are present", async t => {
  const root = await project(t);
  await writeFile(join(root, "Readme.md"), "# Project");
  trace(root, 0, "init");
  assert.match(trace(root, 0, "test").stdout, /Readme\.md/);
});

test("plain directories only expose listed, bounded regular files", async t => {
  const root = await project(t);
  await mkdir(join(root, "docs"));
  await writeFile(join(root, "docs", "guide.md"), "café\n");
  await writeFile(join(root, "big.txt"), Buffer.alloc(128 * 1024 + 1));
  const snapshot = await localSnapshot(root);
  assert.deepEqual(snapshot.files, [
    { path: "big.txt", size: 128 * 1024 + 1 },
    { path: "docs/guide.md", size: 6 },
  ]);
  assert.equal(await snapshot.read(snapshot.files[1]), "café\n");
  await writeFile(join(root, "later.txt"), "later");
  for (const path of ["../outside", join(root, "big.txt"), "docs/../big.txt", "later.txt", "big.txt"]) {
    assert.equal(await snapshot.read({ path, size: 1 }), null);
  }
});

test("working edits and untracked files differ from a pinned Git suite and blobs", async t => {
  const root = await project(t);
  git(root, "init", "-q", "--template=");
  const file = join(root, "run guide.md");
  const config = join(root, "trace.json");
  const suite = { version: 1, tests: [{
    id: "run", name: "Run instructions", assert: { kind: "contains", path: "run guide.md", text: "npm test" },
  }] };
  await writeFile(config, JSON.stringify(suite));
  await writeFile(join(root, ".gitignore"), "ignored.txt\n");
  await writeFile(join(root, "deleted.txt"), "tracked");
  await writeFile(file, "Guide\nnpm test\n");
  git(root, "add", ".");
  git(root, "commit", "-qm", "initial");
  const pinned = await localSnapshot(root, "HEAD");
  await writeFile(file, "staged\n");
  git(root, "add", "run guide.md");
  await writeFile(file, "unstaged\n");
  await rm(join(root, "deleted.txt"));
  await writeFile(join(root, "ignored.txt"), "ignored");
  await writeFile(join(root, "new.txt"), "untracked");
  const working = await localSnapshot(root);
  assert.deepEqual(working.files.map(f => f.path), [".gitignore", "new.txt", "run guide.md", "trace.json"]);
  assert.equal(await working.read({ path: "run guide.md", size: 0 }), "unstaged\n");
  trace(root, 1, "test");
  await writeFile(config, "invalid working suite");
  const report = JSON.parse(trace(root, 0, "test", "--json", "--ref", "HEAD").stdout);
  assert.equal(report.passed, true);
  assert.equal(report.results[0].line, 2);
  assert.equal(report.results[0].path, "run guide.md");
  trace(root, 2, "test", "--ref", "nonexistent");
  await assert.rejects(localSnapshot(root, "--help"), /Invalid Git ref/);
  git(root, "commit", "-qm", "move HEAD");
  assert.equal(await pinned.read(pinned.files.find(f => f.path === "run guide.md")), "Guide\nnpm test\n");
});

test("links cannot supply files, even when swapped in after listing", { skip: process.platform === "win32" }, async t => {
  const root = await project(t);
  const dir = join(root, "docs");
  const outside = join(root, "..", "outside");
  await mkdir(dir);
  await writeFile(join(dir, "guide.md"), "contents");
  await symlink("docs/guide.md", join(root, "trace.json"));
  trace(root, 2, "init");
  trace(root, 2, "validate");
  assert.equal(await readFile(join(dir, "guide.md"), "utf8"), "contents");
  git(root, "init", "-q", "--template=");
  git(root, "add", ".");
  git(root, "commit", "-qm", "links");
  const working = await localSnapshot(root);
  const committed = await localSnapshot(root, "HEAD");
  for (const snapshot of [working, committed]) {
    assert.deepEqual(snapshot.files.map(f => f.path), ["docs/guide.md"]);
  }
  await rename(dir, outside);
  await symlink(outside, dir);
  assert.equal(await working.read(working.files[0]), null);
  assert.deepEqual((await localSnapshot(root)).files, []);
  assert.equal(await committed.read(committed.files[0]), "contents");
});
