import { createHash } from "node:crypto";
import { evaluatorVersion, InvalidSuiteError, McpExecutionError, readSuite, runSuite, type McpRunner } from "agentexperience/core";
import type { ReadinessReport } from "@/lib/readiness";
import { languageOptions } from "@/lib/translations";
import type { TestTask } from "@/lib/test-tasks";
import { database } from "./auth";
import { parseSelection } from "./mcp";
import { modelProviders } from "./model";
import { runPerformance } from "./performance";
import { analyzeReadiness, IncompleteTreeError } from "./readiness";
import { repositorySnapshot, type Revision } from "./repository";
import { reserveModelRequest, type testRequest } from "./test-request";

type Context = NonNullable<Awaited<ReturnType<typeof testRequest>>>;

function scanError(error: unknown) {
  if (error instanceof McpExecutionError) return 424;
  return error instanceof IncompleteTreeError || error instanceof InvalidSuiteError ? 422 : 502;
}

// Only manual runs can supply an approved runner. Neither source code nor AI runs here.
export async function runCommittedSuite(repoId: string, token: string, revision: Revision,
  options: { workflowUrl: string; runner?: never } | { runner?: McpRunner; workflowUrl?: never } = {}) {
  try {
    const { workflowUrl, runner } = options;
    const snapshot = await repositorySnapshot(repoId, token, revision);
    if (!snapshot) return { error: 409 };
    const suite = await readSuite(snapshot);
    const { metrics, inspected, skipped, passed, results } = await runSuite(suite, snapshot, runner);
    const { repository, branch, treeSha, commitSha, files, defaultBranch } = snapshot;
    const report: ReadinessReport = {
      repository, branch, treeSha, commitSha, files: files.length, metrics, inspected, skipped,
      suite: {
        passed, results, version: suite.version, evaluator: evaluatorVersion,
        hash: createHash("sha256").update(JSON.stringify(suite)).digest("hex"),
        defaultBranch: branch === defaultBranch, source: workflowUrl ? "github" : "dashboard", workflowUrl,
      },
    };
    return { report };
  } catch (error) {
    return { error: scanError(error) };
  }
}

// Reruns always use the owner's saved tasks, never replacement text from the caller.
export async function runReadiness(
  context: Context,
  options: { analyzeActions?: unknown; language?: unknown; mcp?: unknown },
  target: { testId: string | null } | { tasks: TestTask[] },
) {
  const { id, userId } = context;
  const { analyzeActions } = options;
  const language = languageOptions.find(({ value }) => value === options.language)?.value;
  if (analyzeActions !== undefined && typeof analyzeActions !== "boolean") return { error: 400 };
  const testId = "testId" in target ? target.testId : null;
  if (analyzeActions && !language) return { error: 400 };
  const mcp = parseSelection(options.mcp);
  if (options.mcp !== undefined && !mcp) return { error: 400 };
  const { rows } = await database().query<{ github_repo_id: string; tasks: TestTask[] }>(
    `SELECT github_repo_id, COALESCE((
       SELECT jsonb_agg(jsonb_build_object('kind', item.kind, 'task', item.task) ORDER BY item.position)
       FROM project_test t JOIN project_test_task item ON item.test_id = t.id
       WHERE t.project_id = p.id AND t.id = $3::uuid
     ), '[]') AS tasks FROM active_project p WHERE p.id = $1 AND p.user_id = $2`,
    [id, userId, testId],
  );
  if (!rows.length || (testId && !rows[0].tasks.length)) return { error: 404 };
  const all = "tasks" in target ? target.tasks : rows[0].tasks;
  const tasks = all.filter((item) => item.kind === "codebase").map((item) => item.task);
  const performance = all.filter((item) => item.kind === "performance").map((item) => item.task);
  if (testId && !mcp && !tasks.length) return { error: 404 };
  if (mcp && !performance.length) return { error: 400 };
  if (analyzeActions && !tasks.length) return { error: 400 };
  const token = await context.githubToken();
  if (!token) return { error: 409 };
  const providers = modelProviders();
  const review = analyzeActions && language ? { tasks, language, providers } : undefined;
  if ((review || mcp) && !providers.length) return { error: 503 };
  // Reserve the first agent decision before opening a connection to a user-supplied server.
  if (mcp && !await reserveModelRequest(userId)) return { error: 429 };
  if (review && !await reserveModelRequest(userId)) return { error: 429 };
  try {
    const report = await analyzeReadiness(rows[0].github_repo_id, token, review);
    if (!report) return { error: 409 };
    if (mcp) {
      try {
        report.performance = await runPerformance(mcp, performance, userId, providers);
      } catch {
        return { error: 424 };
      }
    }
    return { report };
  } catch (error) {
    return { error: scanError(error) };
  }
}
