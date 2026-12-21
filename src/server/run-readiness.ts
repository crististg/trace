import { createHash } from "node:crypto";
import { evaluatorVersion, InvalidSuiteError, McpExecutionError, readSuite, runSuite, type McpRunner } from "agentexperience/core";
import type { ReadinessReport } from "@/lib/readiness";
import { languageOptions } from "@/lib/translations";
import { database } from "./auth";
import { modelProviders } from "./model";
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

// New tests supply parsed codebase tasks. Reruns always use the owner's saved tasks.
export async function runReadiness(
  context: Context,
  options: { analyzeActions?: unknown; language?: unknown },
  target: { testId: string | null } | { tasks: string[] },
) {
  const { id, userId } = context;
  const { analyzeActions } = options;
  const language = languageOptions.find(({ value }) => value === options.language)?.value;
  if (analyzeActions !== undefined && typeof analyzeActions !== "boolean") return { error: 400 };
  const testId = "testId" in target ? target.testId : null;
  if (analyzeActions && !language) return { error: 400 };
  const { rows } = await database().query<{ github_repo_id: string; tasks: string[] }>(
    `SELECT github_repo_id, ARRAY(
       SELECT item.task FROM project_test t JOIN project_test_task item ON item.test_id = t.id
       WHERE t.project_id = p.id AND t.id = $3::uuid AND item.kind = 'codebase'
       ORDER BY item.position
     ) AS tasks FROM project p WHERE p.id = $1 AND p.user_id = $2`,
    [id, userId, testId],
  );
  if (!rows.length || (testId && !rows[0].tasks.length)) return { error: 404 };
  const tasks = "tasks" in target ? target.tasks : rows[0].tasks;
  if (analyzeActions && !tasks.length) return { error: 400 };
  const token = await context.githubToken();
  if (!token) return { error: 409 };
  const review = analyzeActions && language ? { tasks, language, providers: modelProviders() } : undefined;
  if (review && !review.providers.length) return { error: 503 };
  if (review && !await reserveModelRequest(userId)) return { error: 429 };
  try {
    const report = await analyzeReadiness(rows[0].github_repo_id, token, review);
    return report ? { report } : { error: 409 };
  } catch (error) {
    return { error: scanError(error) };
  }
}
