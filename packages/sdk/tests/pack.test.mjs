import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { evaluatorVersion } from "../dist/index.js";

test("packed SDK works in a clean consumer without app dependencies", async (t) => {
  const cwd = await mkdtemp(join(tmpdir(), "trace-consumer-"));
  t.after(() => rm(cwd, { recursive: true, force: true }));
  const run = (cmd, ...args) => execFileSync(cmd, args, { cwd, encoding: "utf8" });
  const [pack] = JSON.parse(run("npm", "pack", join(import.meta.dirname, ".."), "--ignore-scripts", "--json"));
  assert.equal(pack.name, "agentexperience");
  assert.equal(pack.version, evaluatorVersion);
  assert.ok(pack.files.every(({ path }) => /^(dist\/|bin\/trace\.js$|schema\.json$|package\.json$|README\.md$|AGENTS\.md$|LICENSE$)/.test(path)));
  await writeFile(join(cwd, "package.json"), '{"private":true,"type":"module"}');
  run("npm", "install", "--offline", "--ignore-scripts", "--no-audit", "--no-fund", `./${pack.filename}`);
  const cli = join(cwd, "node_modules/.bin/trace");
  assert.match(run(cli, "docs"), /Quick start/);
  assert.match(run(cli, "docs", "--agent"), /trace validate --json/);
  assert.equal(run(cli, "--version").trim(), pack.version);
  run(cli, "init");
  const schema = JSON.parse(await readFile(join(cwd, "node_modules/agentexperience/schema.json"), "utf8"));
  assert.equal(schema.properties.version.const, 1);
  run(cli, "validate");
  await writeFile(join(cwd, "AGENTS.md"), "Run npm test");
  assert.equal(JSON.parse(run(cli, "test", "--json")).passed, true);
  const saved = JSON.parse(run(cli, "run", "--json"));
  assert.deepEqual(JSON.parse(run(cli, "reports", "latest", "--json")), saved);
  run(cli, "baseline", "set");
  assert.deepEqual(JSON.parse(run(cli, "run", "--compare-baseline", "--json")).comparison,
    { regressions: [], improvements: [] });
  const example = run(cli, "docs").split("## Prompt scenarios")[1].match(/```json\n([^`]+)\n```/)[1];
  await writeFile(join(cwd, "trace.prompts.json"), example);
  run(cli, "validate", "--suite", "trace.prompts.json");
  await writeFile(join(cwd, "consumer.ts"), `
    import { defineSuite, localSnapshot, run, runSuite, type Agent, loadReport } from "agentexperience";
    if (!(await run()).passed) throw Error("default suite failed");
    const suite = defineSuite({version: 1, tests: [
      {id: "guide", name: "Guide", assert: {kind: "fileExists", path: "AGENTS.md"}}
    ]});
    if (!(await runSuite(suite, await localSnapshot("."))).passed) throw Error("failed");
    if (!(await run({ suite })).passed) throw Error("inline suite failed");
    const agent: Agent = async ({ attempt }) => attempt === 2 ? "unsure" : "npm ci then npm test";
    const answers = await run({ suite: "trace.prompts.json", agent, runs: 3 });
    if (!answers.passed || answers.results[0].score !== 100) throw Error("scenario failed");
    if (!(await loadReport(".")).passed) throw Error("saved report failed");
  `);
  run(process.execPath, fileURLToPath(import.meta.resolve("typescript/bin/tsc")),
    "--module", "nodenext", "--strict", "consumer.ts");
  run(process.execPath, "consumer.js");
});
