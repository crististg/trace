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
  await writeFile(join(cwd, "consumer.ts"), `
    import { defineSuite, localSnapshot, run, runSuite } from "agentexperience";
    if (!(await run()).passed) throw Error("default suite failed");
    const suite = defineSuite({version: 1, tests: [
      {id: "guide", name: "Guide", assert: {kind: "fileExists", path: "AGENTS.md"}}
    ]});
    if (!(await runSuite(suite, await localSnapshot("."))).passed) throw Error("failed");
    if (!(await run({ suite })).passed) throw Error("inline suite failed");
  `);
  run(process.execPath, fileURLToPath(import.meta.resolve("typescript/bin/tsc")),
    "--module", "nodenext", "--strict", "consumer.ts");
  run(process.execPath, "consumer.js");
});
