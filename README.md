# trace
AX(Agent Experience) testing tool in the cloud

## Run this repository

Use Node.js 22.18+ and PostgreSQL 14+ on macOS or Linux. For an isolated development database, put `initdb`, `pg_ctl`, and `psql` on your PATH. From a fresh checkout:

```bash
npm ci
npm run db:local
npm run db:migrate
npm run dev
```

Open [http://localhost:3000](http://localhost:3000). `db:local` starts PostgreSQL on `127.0.0.1:55432`, with data under `.trace-db/`. On first run it creates the `trace` database, a non-superuser role and a private `.env.local` with random credentials. Use `npm run db:stop` to stop it and `npm run db:local` to restart it. Keep the database and `.env.local` out of version control.

For an existing PostgreSQL database, skip `db:local`. Copy `.env.example` to `.env.local` and set `DATABASE_URL`, `BETTER_AUTH_URL` (the public origin) and `BETTER_AUTH_SECRET` (generate with `openssl rand -hex 32`). Run `npm run db:migrate` with the app dependencies installed. Keep the secret stable: it protects sessions and encrypts provider access and refresh tokens. Use HTTPS and separate credentials for production.

### Google and GitHub

Email registration and login work without provider credentials. Set these **server-only** values in `.env.local`, then restart `npm run dev`:

- [Google OAuth web client](https://console.cloud.google.com/auth/clients): `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`. Authorized redirect URI: `http://localhost:3000/api/auth/callback/google`.
- [GitHub App](https://github.com/settings/apps/new): `GITHUB_CLIENT_ID`, `GITHUB_CLIENT_SECRET` (the OAuth client ID and secret, not the app ID or private key). Callback URL: `http://localhost:3000/api/auth/callback/github`. Grant read-only email addresses and repository metadata. For private repositories, install the app on the selected repositories and authorize it as the user. A classic OAuth app with the default profile/email scopes will not grant private repository access.

Replace `http://localhost:3000` with `BETTER_AUTH_URL` for other environments. Use that exact origin in the browser. Add test users to the provider's consent configuration if required.

Signing in with GitHub connects it automatically. After Google or email sign-in, use **Settings → Connections → Connect GitHub**. Linking requires explicit authorization, even for matching email addresses. A GitHub identity can belong to only one TRACE user. Disconnecting is available when another login method remains; it removes the local connection without deleting previously imported project metadata.

### Run an agent readiness test

Run `npm run db:migrate` on existing installs. Grant the GitHub App **Contents: Read-only** and approve the permission for the selected repository. Hold the ring on an imported project card or its project page for one second (or activate it with Enter or Space). Release early or move outside the ring to cancel. A completed hold opens **New test** and requests AI suggestions for the Codebase analysis tab. Review, edit, remove or add tasks, then choose **Create and run test**. TRACE saves the test and first report together. If the run fails, the dialog keeps the draft for retry. **Run readiness test** on the project or its **Analysis** page also works without a saved task or model key.

Project **History** lists completed runs newest first, including standalone checks and each rerun. Expand a row to review its tasks, timestamp, repository snapshot and results. Older tests saved before automatic runs remain accessible. The sidebar and search link to the eight most recent runs across your projects.

Each run checks the default branch for nine static signals:

- **MCP tools:** a server or SDK reference, tool registration, and an input schema or typed parameters.
- **Sitemap:** XML or a generator, URL entries, and a sitemap reference in robots rules.
- **Agent instructions:** a nonempty `AGENTS.md`, a nonempty `llms.txt`, `llm.txt`, `agents.txt` or `bots.txt`, and examples or links in those files.

Each category shows the percentage of its three signals detected. The readiness ring averages the three scores. Expand a category in **Analysis** or **History** to see what matched, what to check next and a GitHub link to the first matching line in the scanned commit. Older runs without a saved commit link to the current branch, which may have changed. **Issues** lists areas with missing signals. These checks do not establish feature coverage or live behavior. **Check nine signals** on a saved test runs the same checks without sending tasks or code to a model.

TRACE reads the Git tree and up to 16 candidate files (128 KiB each) by blob ID. It skips symlinks and common dependency, build and test directories. Unrecognized layouts or skipped files can result in missed signals. A truncated tree or failed read does not replace the previous result. PostgreSQL stores the repository, branch, commit and tree SHAs, timestamp, counts and findings with source locations, not file bodies. No repository code runs.

### TRACE SDK: run a repository suite

The [SDK and CLI](packages/sdk/README.md) are a separately versioned npm workspace inside the private app. Static tests check files, literal text, the nine readiness signals and minimum category scores. They run offline without an account, database or API keys. [Live MCP checks](packages/sdk/README.md#live-mcp-checks) require an explicitly approved sandbox. Neither mode executes repository code, builds the app or drives a browser or desktop app.

The npm package name is `agentexperience`; its CLI command is `trace`. Before publication, run `npm pack --workspace agentexperience` from this checkout after `npm ci`. In the **target repository**, install that tarball and create a suite:

```sh
npm install -D /absolute/path/to/agentexperience-0.1.0.tgz
npx trace init
npx trace validate
npx trace run
npx trace reports latest --verbose
```

`trace test` runs without saving. `trace run` saves private local reports. Use `trace run --failed` for focused reruns, `trace baseline set` to save a full reference, and `trace run --compare-baseline` to catch regressions in checks and individual readiness signals. See [baselines](packages/sdk/README.md#baselines) for CI usage. For [weighted prompt scenarios](packages/sdk/README.md#prompt-scenarios), use `--suite trace.prompts.json` with an explicit local agent. Keep prompts out of the cloud `trace.json`: cloud runs reject them without sending them to a model.

Edit `trace.json` by hand, use the [typed builder](packages/sdk/README.md#nodejs-api), or open an imported project → **Set up SDK & CI → Generate with traceAI**. Generation analyzes the default branch and offers checks based on detected signals, filtered paths and README headings. Only the draft request sends those choices to the configured AI providers, subject to the same quota and fallback as suggestions. Review, edit, download and commit `trace.json` at the root. No automatic commit or CI opt-in occurs. Test names, expected literals and evidence locations appear in reports; never put secrets in a suite.

`npx trace test --ref HEAD --json` reads the committed suite and inputs, ignoring working edits. Exit codes: `0` passed, `1` failed assertions, `2` invalid input or incomplete execution. A suite's pass/fail is independent of the readiness score.

For live suites, review the committed tool arguments. In **Set up SDK & CI → Allow live MCP checks for this run**, supply an authorized sandbox endpoint, load tools and approve the required read-only definitions. **Run in cloud** checks actual MCP responses without a model. Discovery and live runs count against the shared request budget. The endpoint, token, arguments and raw results are not saved in History. Changing the endpoint or a tool definition requires fresh approval. traceAI drafts only static tests.

The GitHub Actions dispatcher currently supports **static suites only**. It cannot inherit a manual approval. A suite containing a live check returns HTTP `424` without calling tools or recording a partial pass.

### Run in TRACE Cloud and GitHub Actions

1. Run `npm run db:migrate` on the TRACE service and configure the GitHub connection above with read-only repository contents. For Actions, `BETTER_AUTH_URL` must use the public HTTPS origin reachable by the runner.
2. Import the repository. Under **Set up SDK & CI**, **Run in cloud** evaluates the committed default-branch suite, not the draft. History links each result to its commit and shows expected vs. observed values.
3. In **GitHub Actions**, set exact allowed branch names and workflow path, enable runs and save. Create GitHub Actions **repository variables** `TRACE_PROJECT_ID` (the TRACE project UUID shown here) and `TRACE_URL` (public TRACE origin, no path). No permanent TRACE secret is needed.
4. Copy [trace.yml](examples/github-actions/trace.yml) to `.github/workflows/trace.yml` in the target repository. Match the workflow's `push.branches` to the allowed branches (default `main`). Protect the workflow and `trace.json` with normal code review. A merge produces a push on the target branch; this is a post-merge check, not a pre-merge gate.

The job uses `id-token: write` and no checkout. TRACE verifies GitHub's signed identity, checks the imported repository ID, workflow and branch, and reads `trace.json` and source at the signed SHA through the owner's linked GitHub account. The job waits for a result and links to private History. Repeated delivery of the same run and attempt reuses its report; an in-progress duplicate returns `409`. A new GitHub rerun attempt creates a new report. A feature branch never becomes the dashboard's current readiness score. Disconnecting GitHub removes CI authorization.

### SDK verification and release

`npm run test:sdk` covers the SDK, packed consumer install, signed identity fixtures and workflow exit codes offline. `npm run test:auth` covers the database integration with mocked GitHub and AI responses. Run `npm run build` to check the production app. Rebuild with `npm run build:sdk` after editing SDK sources during local development.

Before publishing, confirm availability of the unscoped `agentexperience` name, match the evaluator and package versions, inspect `npm pack --workspace agentexperience --dry-run`, and verify a passing push, a failing push and a merge on an authorized test repository against deployed TRACE. Check the exact SHA, private link and report count for each. Publish only the SDK workspace after release approval, never the app.

### Run Agent performance tasks

Agent performance tasks run in a real browser against the project's live site. The web app only queues them; a separate **runner** process claims queued rows from the `agent_run` table (`FOR UPDATE SKIP LOCKED`, woken by `NOTIFY agent_run`), drives Chromium with Playwright and writes back the result and each step.

1. On a project page, under **Agent performance**, save the site URL (a public `http(s)` origin; prefer staging) and choose **Run agent tasks** for a saved test. Each click counts once against the shared AI request budget; only one batch per project can be pending.
2. Start the runner next to the app: `npm run runner`. It needs `DATABASE_URL` and `OPENROUTER_API_KEY` or `GROQ_API_KEY`, plus Playwright's Chromium (`npx playwright install --with-deps chromium`). Or build the container, which already includes Chromium and its libraries:

   ```sh
   docker build -f runner/Dockerfile -t trace-runner .
   docker run --rm --env-file .env.local \
     -e DATABASE_URL=postgres://USER:PASSWORD@host.docker.internal:55432/trace trace-runner
   ```

Each step sends the task, current URL, the last eight actions and the page's ARIA snapshot (up to 12,000 characters) to the configured model, which picks one action: click, fill, select, press, goto, scroll, back or done. A run stops at 15 steps or 3 minutes. **Passed** means the agent reported success; this is the agent's own claim, not yet checked by a separate judge. A crashed browser or unreachable site is retried once and then marked **Error**.

Every run uses a fresh browser context without downloads or service workers. Requests to non-HTTP schemes and to hosts that resolve to private, loopback or link-local addresses are blocked (set `TRACE_RUNNER_ALLOW_PRIVATE=1` outside production to test a local site). The browser resolves names itself, so this check is best effort: in production, run the runner in its own network with egress rules that deny private ranges and the cloud metadata endpoint. The agent is told not to buy, pay, enter real personal data or submit forms that change data, but it cannot be guaranteed to obey; only point it at sites you are authorized to test.

`npm run test:runner` covers the browser loop against a local fixture site with scripted decisions, and the queue against the migrated database.

### Analyze saved actions with AI

Configure a model key as described below. Select **Analyze actions with AI** in **New test** after entering **Codebase analysis** tasks, or use it on a saved test in **History**. TRACE runs the nine checks and searches the same snapshot for up to 12 additional files by task keywords and relevant paths. It sends the codebase tasks, language, selected paths and excerpts (up to 40 lines and 1,600 characters per file) to OpenRouter, or Groq if OpenRouter is unavailable or returns invalid results. Both may receive the data and charge for a request. Filtering sensitive paths and lines is best effort. Only use this option for tasks and code you are authorized to share.

Expand **MCP tool coverage**, **Sitemap** or **Agent instructions** in the test or on **Analysis**. The [system prompt](src/server/readiness-actions.ts) assesses each task independently under all three headings. Each finding explains the verdict, cites available file and line ranges and suggests a next step where applicable. “Not applicable” means the category is outside the task’s scope (such as indexing a private cart); “Insufficient evidence” means the excerpts cannot answer the question.

TRACE validates task order, categories and excerpt references. Citations identify the supplied excerpts, not proof that a conclusion is correct. AI findings do not change the nine-signal score. Neither mode runs Agent performance tasks. Failed analysis leaves the previous report in place.

### Run agent performance tasks with MCP

On an imported project, open **New test → Agent performance**. Enter a task, enable **Run agent tasks with MCP**, paste a public HTTPS Streamable HTTP endpoint and optionally a short-lived, least-privilege bearer token. Choose **Load tools**, review the list and select only the tools needed. **Create and run test** runs the repository checks first, then the agent. A model key (below) and GitHub access are required. You can also expand an existing test in **History** to run its saved performance tasks with a fresh selection.

Use an authorized sandbox. Tools can change real data and retries can repeat effects. TRACE skips tools marked destructive or requiring asynchronous MCP tasks, but server annotations are not a safety guarantee. OpenRouter or Groq may receive tasks, selected tool definitions, arguments and excerpts of tool results. TRACE stores the host, tasks, outcomes, tool names and timings in the run report, not the endpoint path, bearer token, arguments or raw responses. Do not put credentials in task text.

The client supports JSON and event-stream responses over Streamable HTTP. It does not launch processes, implement legacy HTTP+SSE or negotiate interactive OAuth. Redirects and private addresses are blocked. For local development only, set `TRACE_LOCAL_MCP_URL` to one exact loopback URL such as `http://127.0.0.1:4000/mcp` and restart Next.js. All users of that development instance can target that endpoint.

The agent has 50 seconds across the run and up to four tool calls per task. Choose at most 16 tools with a combined schema and description budget of 48,000 characters. If definitions change, reload the list. **History** shows each tool call; **Analysis → Task completion** shows the latest live result, independent of readiness. Completion is the agent’s judgment after a successful tool result, not independent verification of the application state.

### Test suggestions

In **New test**, up to three proposed codebase tasks appear as editable fields. Choose **Enter tasks manually** to skip waiting; manual entry also works if suggestions are unavailable. Optionally name the test and add up to ten tasks per tab. Agent performance covers product workflows; Codebase analysis covers checks such as MCP coverage and navigation. One submission groups all nonempty tasks from both tabs in order. Without AI analysis or MCP execution, only the nine repository checks run and the custom task text is saved for later.

To enable **Suggest with AI**, set one or both server-only keys in `.env.local` and restart Next.js. Give the GitHub App **Contents: Read-only** access to the selected repository and approve any updated installation permissions.

- `OPENROUTER_API_KEY` is tried first. `OPENROUTER_MODEL` defaults to `openai/gpt-4.1-mini`.
- `GROQ_API_KEY` enables Groq when OpenRouter is unconfigured, fails, times out or returns invalid suggestions. `GROQ_MODEL` defaults to `openai/gpt-oss-20b`. A valid empty list does not trigger a second request.

Model overrides must support strict JSON schema responses. Requesting suggestions reads the default branch's file tree and a root `README.md` up to 64 KiB. Up to 120 selected file paths and 24 README headings are sent to the providers attempted, which may include both OpenRouter and Groq. These may contain private project information. Source file bodies, credentials and manual drafts are not included in the suggestion prompt. Each provider may charge for its attempt. Suggestions, AI action analyses, MCP tool discovery and each agent decision share a limit of 20 requests per user per hour. Selecting a suggestion edits the draft without starting a run.

`npm run test:auth` uses the migrated local database, a loopback MCP fixture and simulated provider responses. It exercises sign-in, linking, imports, test creation, readiness runs, MCP discovery and execution, suggestions, isolation between users, and unlinking, and removes its temporary accounts. Live consent requires the provider registrations above.
