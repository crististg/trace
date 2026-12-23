import { useState } from "react";
import { useRouter } from "next/router";
import { GitBranchIcon, GitCommitHorizontalIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { McpRerun } from "@/components/McpPerformance";
import { ActionFindings } from "@/components/ResultEvidence";
import type { McpSelection } from "@/lib/performance";
import type { TestTask } from "@/lib/test-tasks";
import { useLanguage } from "@/lib/language";
import type { ActionFinding, ReadinessRun } from "@/lib/readiness";
import type { Score } from "@/lib/scores";

export function runError(status: number, analyzeActions: boolean) {
  if (status === 409) return "test.githubAccess";
  if (status === 422) return "readiness.incomplete";
  if (status === 424) return "mcp.failed";
  if (status === 429) return "test.limited";
  if (status === 503) return "readiness.unconfigured";
  return analyzeActions ? "readiness.analysisError" : "readiness.error";
}

export function historyPath(projectId: string) {
  return `/dashboard/projects/${encodeURIComponent(projectId)}/history`;
}

export function runPath(projectId: string, runId: string) {
  return `${historyPath(projectId)}?run=${encodeURIComponent(runId)}#run-${encodeURIComponent(runId)}`;
}

export function runTime(value: string) {
  return `${new Date(value).toISOString().slice(0, 19).replace("T", " ")} UTC`;
}

export function useReadiness(projectId: string, onResult: (run: ReadinessRun) => Promise<boolean>) {
  const { t, language } = useLanguage();
  const router = useRouter();
  const [pending, setPending] = useState<string | null>(null);
  const [failure, setFailure] = useState<{ key: string; message: string } | null>(null);

  async function run(key: string, testId?: string, analyzeActions = false, mcp?: McpSelection) {
    if (pending) return;
    setPending(key);
    setFailure(null);
    try {
      const response = await fetch(`/api/projects/${encodeURIComponent(projectId)}/readiness`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ testId, analyzeActions, language, mcp }),
      });
      if (response.status === 401) {
        void router.replace("/sign-in");
        return;
      }
      if (!response.ok) {
        setFailure({ key, message: runError(response.status, analyzeActions) });
        return;
      }
      await onResult(await response.json());
    } catch {
      setFailure({ key, message: "readiness.error" });
    } finally {
      setPending(null);
    }
  }

  return function action(testId?: string, entryId?: string, tasks: TestTask[] = []) {
    const key = entryId ?? testId ?? "project";
    const aiKey = `${key}:ai`;
    const mcpKey = `${key}:mcp`;
    const hasCodebase = tasks.some((task) => task.kind === "codebase");
    return (
      <div className="flex flex-wrap items-center gap-2">
        {(!testId || hasCodebase) && (
          <Button size="sm" disabled={pending !== null} onClick={() => run(key, testId)}>
            {t(pending === key ? "readiness.running" : testId ? "readiness.static" : "readiness.run")}
          </Button>
        )}
        {testId && hasCodebase && (
          <>
            <Button size="sm" disabled={pending !== null} onClick={() => run(aiKey, testId, true)}>
              {t(pending === aiKey ? "readiness.analyzing" : "readiness.analyze")}
            </Button>
            <p className="w-full max-w-prose text-xs leading-relaxed text-muted-foreground">{t("readiness.disclosure")}</p>
          </>
        )}
        {testId && tasks.some((task) => task.kind === "performance") && (
          <McpRerun projectId={projectId} pending={pending !== null} running={pending === mcpKey}
            run={(selection) => run(mcpKey, testId, false, selection)} />
        )}
        {failure && [key, aiKey, mcpKey].includes(failure.key) && <p role="alert" className="w-full text-sm">{t(failure.message)}</p>}
      </div>
    );
  };
}

export function ReadinessInfo({ run }: { run: ReadinessRun }) {
  const { t } = useLanguage();
  const revision = run.commitSha ?? run.treeSha;
  return (
    <div className="space-y-1.5 text-xs leading-relaxed wrap-anywhere text-muted-foreground">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <span className="inline-flex min-w-0 items-center gap-1.5">
          <GitBranchIcon className="size-3.5 shrink-0" aria-hidden="true" />
          <code>{run.branch}</code>
        </span>
        {run.repository && run.commitSha ? (
          <a className="inline-flex items-center gap-1.5 hover:underline focus-visible:underline"
            href={`https://github.com/${run.repository}/commit/${run.commitSha}`}
            title={revision} target="_blank" rel="noopener noreferrer">
            <GitCommitHorizontalIcon className="size-4" aria-hidden="true" />
            <code>{revision.slice(0, 8)}</code>
          </a>
        ) : <code title={revision}>{revision.slice(0, 8)}</code>}
        <time dateTime={run.createdAt}>{runTime(run.createdAt)}</time>
      </div>
      <p>{t("readiness.scope", run.files, run.inspected, run.skipped)}</p>
      {run.actions && (
        <details className="pt-2">
          <summary className="cursor-pointer font-medium text-foreground">{t("readiness.actions", run.actions.length)}</summary>
          <ActionFindings actions={run.actions} run={run} />
        </details>
      )}
    </div>
  );
}

export type ReadinessScore = Score & { actions?: ActionFinding[] };

export function useReadinessScores(run?: ReadinessRun | null): ReadinessScore[] | undefined {
  const { t } = useLanguage();
  return run?.metrics.map(({ id, score, checks, actions }) => ({
    id,
    score,
    actions,
    label: t(`scores.${id}`),
    detail: t("readiness.found", checks.filter((check) => check.path).length, checks.length),
    marks: checks.map((check) => ({
      id: check.id,
      label: t(`readiness.${check.id}`),
      detail: t(`readiness.${check.path ? "detected" : "absent"}.${check.id}`),
      tone: check.path ? "good" : "bad",
    })),
  }));
}
