# agentexperience

Catch changes that make your repository harder for coding agents to use. For example, fail a check if the setup instructions lose the test command. Static checks run offline, without an account or model key. TRACE does not execute your project or visit sitemap URLs.

**Using a coding agent?** Give it [AGENTS.md](./AGENTS.md) or run `npx trace docs --agent`. The full human guide ships with the CLI as `npx trace docs`.

## Quick start

Use Node.js 22.18+ and Git on `PATH` for Git projects. Install `agentexperience` as a dev dependency at the repository root. The executable is named `trace`, not `agentexperience`.

```sh
# Before the first npm release, install the local tarball instead:
npm install -D /path/to/agentexperience-0.1.0.tgz
# After release: npm install -D agentexperience
```

Create your first suite and run it:

```sh
npx trace init
npx trace test
```

`init` writes **one file**, `trace.json`. It sets minimum scores from the signals found today, so the next run can catch regressions. If there are no signals, it checks for an existing README or asks for a nonempty `AGENTS.md`. It never overwrites a suite. If you already have one, skip `init`.

Open `trace.json` in your editor for autocomplete. To protect a specific instruction, add this object to `tests`:

```json
{
  "id": "test-command",
  "name": "Document the test command",
  "assert": { "kind": "contains", "path": "AGENTS.md", "text": "npm test" }
}
```

Replace `npm test` with your actual command. Run `npx trace test` again. A passing check prints its source location. If it fails, look at **Expected** and **Observed**: `Missing` means the file is absent; `Literal not found` means the file exists but the exact text is missing. Correct the docs or the assertion, then commit `trace.json` with the change.

## Everyday commands

- `npx trace validate` checks syntax, IDs and assertion types without evaluating the tests.
- `npx trace test --ref HEAD` tests **both** the suite and files from the last commit. Use a SHA instead of `HEAD` to reproduce a particular run. No checkout is required.
- `npx trace test --json` produces one machine-readable report. `npx trace validate --json` lists the validated test IDs.
- `npx trace --help` lists commands and flags. `npx trace --version` prints the evaluator version.

Without `--ref`, TRACE reads current files, including unstaged edits and nonignored untracked files. Deleted files are absent. Plain directories work without Git and skip `node_modules` and `.git` directories.

`test --json` writes `passed`, `results`, `metrics`, `inspected`, and `skipped` to stdout. Each result includes its ID, name, outcome, expected and observed values, and a path and line when available. Execution errors with `--json` produce `{ "error": "..." }` on stderr.

- `0`: command succeeded; for `test`, every assertion passed.
- `1`: at least one assertion failed.
- `2`: invalid usage, missing or invalid suite, unavailable revision, or scan error.

## Writing checks

Use 1–20 tests with unique IDs. Each test has one assertion. For example:

```json
{
  "$schema": "./node_modules/agentexperience/schema.json",
  "version": 1,
  "tests": [
    {
      "id": "guide",
      "name": "Include the agent guide",
      "assert": { "kind": "fileExists", "path": "AGENTS.md" }
    },
    {
      "id": "test-command",
      "name": "Document how to run tests",
      "assert": { "kind": "contains", "path": "AGENTS.md", "text": "npm test" }
    },
    {
      "id": "tools",
      "name": "Register an MCP tool",
      "assert": { "kind": "signal", "signal": "mcp.tools" }
    },
    {
      "id": "discovery",
      "name": "Meet the sitemap threshold",
      "assert": { "kind": "score", "category": "sitemap", "min": 67 }
    }
  ]
}
```

`fileExists` and `contains` target exact, root-relative paths using `/`. `contains` matches a case-sensitive literal, not a regular expression. `signal` checks for static evidence in a bounded sample. `score` compares the category's rounded percentage of detected signals with an inclusive integer minimum from 0 to 100.

- `instructions`: `instructions.agents`, `instructions.guide`, `instructions.examples`
- `mcp`: `mcp.sdk`, `mcp.tools`, `mcp.schema`
- `sitemap`: `sitemap.map`, `sitemap.locations`, `sitemap.discovery`

A missing signal means the sample did not show it. Use an exact path assertion when a particular file matters. Suites are limited to 64 KiB and text reads to 128 KiB per file. Local snapshots exclude symlinks and reject listings over 50,000 entries or Git output over 16 MiB.

## Live MCP checks

An `mcp` assertion calls a specific tool once and checks its result without a model. In `trace.json`:

```json
{
  "version": 1,
  "tests": [{
    "id": "pear-stock",
    "name": "Pears are in stock",
    "assert": {
      "kind": "mcp",
      "tool": "product.find",
      "arguments": { "query": "pear" },
      "expect": { "path": ["products", "0", "inStock"], "equals": true }
    }
  }]
}
```

`path` starts at `structuredContent`. Each segment selects an own property or a zero-based array index. `equals` checks a string, number, boolean or null without type coercion. A missing value never equals null. For text tools, replace `expect` with `{ "textContains": "in stock" }` to require a case-sensitive literal in one text block. A tool reporting `isError` always fails.

Install the optional MCP client alongside `agentexperience` in the **target repository**. Review the suite and run it only against an authorized Streamable HTTP sandbox:

```sh
npm install -D @modelcontextprotocol/sdk@^1.32.3
TRACE_MCP_URL=http://127.0.0.1:4000/mcp npx trace test --allow-tool product.find
```

Repeat `--allow-tool` for each trusted tool. The local runner accepts HTTPS or HTTP on `127.0.0.1`. Set `TRACE_MCP_TOKEN` through your environment if needed. Never put secrets in test arguments, names, or expectations. The SDK does not load `.env` files.

The runner checks the whole selection before the first tool call. Tools must advertise `readOnlyHint: true` and must not be marked destructive or require asynchronous tasks. Annotations are not a safety guarantee. Use a least-privilege token and review the arguments. A suite can contain up to eight live calls, each with a JSON object of arguments up to 4,096 serialized characters. The session has a 50-second deadline. `--ref` pins the suite and repository files, not the state of the sandbox.

Reports contain the check name, tool, comparison type, and outcome (`matched`, `mismatch`, `missing`, or `tool-error`), without raw outputs or arguments. A failed comparison exits `1`; missing approvals, unsupported tools, and connection errors exit `2`. Static checks require no MCP dependency or connection.

## Node.js API

For the same result as `trace test`, use `run()`. It resolves `trace.json` relative to the current directory. Pass `{ root, ref }` to choose a different project or commit, or `{ suite }` to run a typed definition directly.

```ts
import { run } from "agentexperience";

const report = await run();
for (const check of report.results.filter(check => !check.passed)) {
  console.error(check.id, check.expected, check.observed);
}
process.exitCode = report.passed ? 0 : 1;
```

Failed assertions return a report. Invalid inputs and execution failures throw. For custom integrations use `runSuite()` with a snapshot as shown below.

Use the typed builder in a local script to generate the same data you would write by hand. Commit the JSON, not a script that needs to run on TRACE Cloud.

```ts
import { writeFile } from "node:fs/promises";
import { defineSuite } from "agentexperience";

const suite = defineSuite({
  version: 1,
  tests: [{
    id: "test-command",
    name: "Document the test command",
    assert: { kind: "contains", path: "AGENTS.md", text: "npm test" },
  }],
});
await writeFile("trace.json", JSON.stringify(suite, null, 2) + "\n", { flag: "wx" });
```

Run a saved suite:

```js
import { localSnapshot, readSuite, runSuite } from "agentexperience";

const snapshot = await localSnapshot(process.cwd(), "HEAD"); // Omit "HEAD" for working files.
const suite = await readSuite(snapshot);
const report = await runSuite(suite, snapshot);
console.log(report.results);
process.exitCode = report.passed ? 0 : 1;
```

Working file contents are read on demand. Use a commit for reproducible runs. To supply your own files, import `validateSuite` and `runSuite` from `agentexperience/core` and pass a snapshot with `files: { path, size }[]` (sizes in bytes) and an async `read(file)` returning text or `null`. Set `truncated: true` for incomplete trees so the evaluator rejects them.

For a live suite, import `localMcp` from `agentexperience/mcp` and pass `localMcp({ url, token, allowTools: ["product.find"] })` as the third argument to `runSuite`. Keep the endpoint and approval list outside the repository under test.

## TRACE Cloud and GitHub Actions

1. Import the repository into TRACE and grant read access to its contents. Commit `trace.json` to the default branch. In **Set up SDK & CI**, choose **Run in cloud**. The result appears in History. **Generate with traceAI** creates an editable draft, not a commit.
2. For static suites, open **GitHub Actions** in that dialog. Download `trace.yml`, match its push branches to the allowed list, and save the workflow path and opt-in.
3. Add the displayed `TRACE_URL` and `TRACE_PROJECT_ID` as GitHub Actions repository variables. Commit the workflow at `.github/workflows/trace.yml` or the path you configured. No checkout, npm install or permanent TRACE token is needed on the runner.
4. Push to an enabled branch. The run summary links to the report for that exact SHA. Merging into the branch triggers a push **after** the merge, not a pre-merge gate.

If local and cloud results differ, check the commit, evaluator version and whether `trace.json` is tracked. HTTP `403` usually means the repository, workflow or branch doesn't match the opt-in. For `422`, validate the committed suite and check file sizes. `424` can mean lost GitHub access or a live MCP check, which unattended cloud dispatch does not authorize.
