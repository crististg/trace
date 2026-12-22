# agentexperience

Test whether your repo gives coding agents what they need. Check that the test command is documented, ask a model to find it, and catch regressions before you merge. TRACE scores repository evidence separately from model answers. Static checks run offline without an account or model key.

**Using a coding agent?** Give it [AGENTS.md](./AGENTS.md) or run `npx trace docs --agent`. The full human guide ships with the CLI as `npx trace docs`.

## Quick start

### Install the SDK

Use Node.js 22.18+ and Git on `PATH` for Git projects. Install `agentexperience` as a dev dependency at the repository root. The executable is named `trace`, not `agentexperience`.

```sh
# Before the first npm release, install the local tarball instead:
npm install -D /path/to/agentexperience-0.1.0.tgz
# After release: npm install -D agentexperience
```

### Run your first suite

Create your first suite and run it:

```sh
npx trace init
npx trace run
npx trace reports latest --verbose
```

`init` writes **one file**, `trace.json`. It sets minimum scores from the signals found today, so the next run can catch regressions. If there are no signals, it checks for an existing README or asks for a nonempty `AGENTS.md`. It never overwrites a suite. If you already have one, skip `init`.

`run` saves a local report. `reports latest --verbose` shows the source files and lines behind the nine readiness signals. Prefer a quick check without writing anything? Use `npx trace test`.

### Add a check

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

### Run and inspect tests

- `npx trace run --scenario test-command` runs one test by ID, regardless of assertion type. Repeat `--scenario` or separate IDs with commas. Unknown IDs are errors.
- `npx trace run --failed` retries only failed checks from the last saved run against your current files. Supply any required approvals, context or `--ref` again. If nothing failed, it exits successfully without writing another report.
- `npx trace reports` lists the latest 20 runs. `npx trace reports latest test-command` explains one result. Replace `latest` with a report ID to review an older run.
- `npx trace validate` checks syntax, IDs and assertion types without evaluating the tests.
- `npx trace test --ref HEAD` tests **both** the suite and files from the last commit. Use a SHA instead of `HEAD` to reproduce a particular run. No checkout is required.
- `npx trace test --json` produces one machine-readable report. `npx trace validate --json` lists the validated test IDs.
- `npx trace --help` lists commands and flags. `npx trace --version` prints the evaluator version.

### Repository snapshots

Without `--ref`, TRACE reads current files, including unstaged edits and nonignored untracked files. Deleted files are absent. Plain directories work without Git and skip `node_modules` and `.git` directories.

### JSON and exit codes

`test --json` writes `passed`, `results`, `metrics`, `inspected`, and `skipped` to stdout. Each result includes its ID, name, outcome, expected and observed values, and a path and line when available. Execution errors with `--json` produce `{ "error": "..." }` on stderr.

- `0`: command succeeded. Viewing a report does not rerun its checks.
- `1`: at least one assertion failed or a requested comparison found a regression.
- `2`: invalid usage, missing or invalid suite, unavailable revision, or scan error.

## Baselines

### Compare runs

Save a full run you trust. After editing your repo, compare a new run to it:

```sh
npx trace run
npx trace baseline set
# Make a change, then:
npx trace run --compare-baseline
```

TRACE flags a missing test, a pass becoming a failure, a lower scenario or readiness score, or the loss of an individual readiness signal. For example, adding `llms.txt` while deleting `AGENTS.md` can leave the percentage unchanged. The comparison still flags `instructions.agents`. `--json` keeps assertion status in `passed` and lists `comparison.regressions` and `comparison.improvements` separately. Check the process exit code for the combined result.

### Named baselines

Use `trace baseline set release --from <report-id>` for a named reference. `trace baseline list` and `trace baseline show release` inspect it. `trace baseline compare release --report <report-id>` checks only for regressions without running anything. A missing report ID defaults to the latest; the default name is `default`. Filtered runs cannot set or compare baselines. Use the same provider and model for a prompt comparison, and keep prompts, rubrics, context selection and repeat counts consistent.

### Sharing and CI

`trace run` stores reports in `.trace/reports/` with a local Git ignore rule. They can contain file paths, static expectations, check labels and model identifiers. Keep them private. Review and commit only `.trace/baselines/*.json` if you want to share a reference. Baselines contain the report ID, test IDs, outcomes, scores, detected signals and an optional hash of the agent label. To gate CI with a committed baseline, run `npx --no-install trace run --compare-baseline` after checkout and dependency installation. This is a local CLI step, independent of the cloud dispatcher.

## Writing checks

### Suite format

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

### Assertion types

`fileExists` and `contains` target exact, root-relative paths using `/`. `contains` matches a case-sensitive literal, not a regular expression. `signal` checks for static evidence in a bounded sample. `score` compares the category's rounded percentage of detected signals with an inclusive integer minimum from 0 to 100.

### Readiness signals

- `instructions`: `instructions.agents`, `instructions.guide`, `instructions.examples`
- `mcp`: `mcp.sdk`, `mcp.tools`, `mcp.schema`
- `sitemap`: `sitemap.map`, `sitemap.locations`, `sitemap.discovery`

A missing signal means the sample did not show it. Use an exact path assertion when a particular file matters. Suites are limited to 64 KiB and text reads to 128 KiB per file. Local snapshots exclude symlinks and reject listings over 50,000 entries or Git output over 16 MiB.

## Prompt scenarios

### Define a scenario

Can a model find the right commands from your README? Save this example as **`trace.prompts.json`** next to your static `trace.json`. Replace the commands with your project's real ones.

```json
{
  "$schema": "./node_modules/agentexperience/schema.json",
  "version": 1,
  "tests": [{
    "id": "onboarding",
    "name": "Find the install and test commands",
    "assert": {
      "kind": "scenario",
      "prompt": "Using the supplied docs, how do I install dependencies and run the tests? Give the exact commands.",
      "judge": [
        { "check": "Install dependencies", "contains": "npm ci", "weight": 1 },
        { "check": "Run tests", "contains": "npm test", "weight": 3 }
      ],
      "minScore": 75
    }
  }]
}
```

### Run a scenario

Validate offline. Review the prompt and README before sending them to a provider. With `OPENROUTER_API_KEY` already set in your environment:

```sh
npx trace validate --suite trace.prompts.json
npx trace run --suite trace.prompts.json --agent openrouter --context README.md --runs 3
npx trace reports latest onboarding
```

Each attempt is one model request, billed by the provider. `--runs` accepts 1 (default), 3 or 5. TRACE shows every score and uses the median attempt's checks. Only prompts repeat; static and MCP checks run once. Each attempt has a 30-second deadline. A timeout or incomplete answer is an execution error, not a zero.

### Scoring

The judge runs locally. Each of 1–10 uniquely labeled checks looks for a case-sensitive literal in the answer. A check's weight defaults to 1 and must be positive and at most 100. The score is the rounded percentage of matched weight; only a perfect match gets 100. Here, `npm test` alone earns 75 and passes. Omit `minScore` to require 100. This checks what an answer says, not whether the commands were executed or correct in context.

### Providers and context

The CLI adapters are single-turn models, not shell agents. `--agent openrouter` uses `OPENROUTER_MODEL` (default `openai/gpt-4.1-mini`); `--agent groq` uses `GROQ_API_KEY` and `GROQ_MODEL` (default `openai/gpt-oss-20b`). No automatic fallback. Only the task and explicitly chosen documents are sent as user input. Repeat `--context` for more root-relative `.md`, `.mdx`, `.rst` or `.txt` files (64 KiB combined, including labels). Without it the model sees no repository files. Never include secrets. Reports keep scores and check labels, not prompt text, documentation, judge literals or answers from scenarios.

`--suite` accepts root-level `trace.<name>.json` files for `validate`, `run` and `test`. You may mix assertions locally. Keep `trace.json` static for GitHub Actions dispatch: TRACE Cloud does not implicitly pay for or send prompts and rejects committed prompt scenarios in `trace.json` with `422`.

## Live MCP checks

### Tool assertions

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

### Connect a sandbox

Install the optional MCP client alongside `agentexperience` in the **target repository**. Review the suite and run it only against an authorized Streamable HTTP sandbox:

```sh
npm install -D @modelcontextprotocol/sdk@^1.32.3
TRACE_MCP_URL=http://127.0.0.1:4000/mcp npx trace test --allow-tool product.find
```

Repeat `--allow-tool` for each trusted tool. The local runner accepts HTTPS or HTTP on `127.0.0.1`. Set `TRACE_MCP_TOKEN` through your environment if needed. Never put secrets in test arguments, names, or expectations. The SDK does not load `.env` files.

The runner checks the whole selection before the first tool call. Tools must advertise `readOnlyHint: true` and must not be marked destructive or require asynchronous tasks. Annotations are not a safety guarantee. Use a least-privilege token and review the arguments. A suite can contain up to eight live calls, each with a JSON object of arguments up to 4,096 serialized characters. The session has a 50-second deadline. `--ref` pins the suite and repository files, not the state of the sandbox.

### Results and errors

Reports contain the check name, tool, comparison type, and outcome (`matched`, `mismatch`, `missing`, or `tool-error`), without raw outputs or arguments. A failed comparison exits `1`; missing approvals, unsupported tools, and connection errors exit `2`. Static checks require no MCP dependency or connection.

## Node.js API

### Run a suite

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

### Custom agents

To try the prompt example offline, supply a deterministic answer. Replace the callback with your own agent to test a real integration. It receives `{ id, prompt, attempt, signal }`; forward the abort signal to long-running work.

```ts
import { run, type Agent } from "agentexperience";

const agent: Agent = async ({ attempt }) =>
  attempt === 2 ? "I don't know." : "npm ci then npm test";
const report = await run({
  suite: "trace.prompts.json", scenarios: ["onboarding"], agent, runs: 3,
});
console.log(report.results[0].attempts); // [100, 0, 100]
```

`run()` never writes history automatically. For persistence, use `saveReport(root, report, { ref, partial, agent })` with a nonsecret agent label and `partial: true` for filtered runs. Use `loadReport(root, id)`, `setBaseline(root, saved, name)` and `compareBaseline(saved, await loadBaseline(root, name))` for the same comparison as the CLI.

### Define a suite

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

### Snapshots and MCP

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

### Connect a repository

Import the repository into TRACE and grant read access to its contents. Commit `trace.json` to the default branch. In **Set up SDK & CI**, choose **Run in cloud**. The result appears in History. **Generate with traceAI** creates an editable draft, not a commit.

### GitHub Actions

1. For static suites, open **GitHub Actions** in that dialog. Download `trace.yml`, match its push branches to the allowed list, and save the workflow path and opt-in.
2. Add the displayed `TRACE_URL` and `TRACE_PROJECT_ID` as GitHub Actions repository variables. Commit the workflow at `.github/workflows/trace.yml` or the path you configured. No checkout, npm install or permanent TRACE token is needed on the runner.
3. Push to an enabled branch. The run summary links to the report for that exact SHA. Merging into the branch triggers a push **after** the merge, not a pre-merge gate.

### Troubleshooting

If local and cloud results differ, check the commit, evaluator version and whether `trace.json` is tracked. HTTP `403` usually means the repository, workflow or branch doesn't match the opt-in. For `422`, validate the committed suite and check file sizes. `424` can mean lost GitHub access or a live MCP check, which unattended cloud dispatch does not authorize.
