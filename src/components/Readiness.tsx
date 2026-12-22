import { useState } from "react";
import { useRouter } from "next/router";
import { Button } from "@/components/ui/button";
import { useLanguage } from "@/lib/language";
import type { ActionFinding, ReadinessRun } from "@/lib/readiness";
import type { Score } from "@/lib/scores";

export function runError(status: number, analyzeActions: boolean) {
  if (status === 409) return "test.githubAccess";
  if (status === 422) return "readiness.incomplete";
  if (status === 429) return "test.limited";
  if (status === 503) return "readiness.unconfigured";
  return analyzeActions ? "readiness.analysisError" : "readiness.error";
}

export function historyPath(projectId: string) {
  return `/dashboard/projects/${encodeURIComponent(projectId)}/history`;
}

export function runPath(projectId: string, runId: string) {
  return `/dashboard/projects/${encodeURIComponent(projectId)}?run=${encodeURIComponent(runId)}#run-${encodeURIComponent(runId)}`;
}

export function runTime(value: string) {
  return `${new Date(value).toISOString().slice(0, 19).replace("T", " ")} UTC`;
}

export function useReadiness(projectId: string, onResult: (run: ReadinessRun) => Promise<boolean>) {
  const { t, language } = useLanguage();
  const router = useRouter();
  const [pending, setPending] = useState<string | null>(null);
  const [failure, setFailure] = useState<{ key: string; message: string } | null>(null);

  async function run(key: string, testId?: string, analyzeActions = false) {
    if (pending) return;
    setPending(key);
    setFailure(null);
    try {
      const response = await fetch(`/api/projects/${encodeURIComponent(projectId)}/readiness`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(analyzeActions ? { testId, analyzeActions, language } : { testId }),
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

  return function action(testId?: string, entryId?: string) {
    const key = entryId ?? testId ?? "project";
    const aiKey = `${key}:ai`;
    return (
      <div className="flex flex-wrap items-center gap-2">
        <Button size="sm" disabled={pending !== null} onClick={() => run(key, testId)}>
          {t(pending === key ? "readiness.running" : testId ? "readiness.static" : "readiness.run")}
        </Button>
        {testId && (
          <>
            <Button size="sm" disabled={pending !== null} onClick={() => run(aiKey, testId, true)}>
              {t(pending === aiKey ? "readiness.analyzing" : "readiness.analyze")}
            </Button>
            <p className="w-full max-w-prose text-xs leading-relaxed text-muted-foreground">{t("readiness.disclosure")}</p>
          </>
        )}
        {(failure?.key === key || failure?.key === aiKey) && <p role="alert" className="w-full text-sm">{t(failure.message)}</p>}
      </div>
    );
  };
}

export function ReadinessInfo({ run }: { run: ReadinessRun }) {
  const { t } = useLanguage();
  return (
    <div className="space-y-1 text-xs leading-relaxed wrap-anywhere text-muted-foreground" role="status">
      <p>
        {run.branch} · <code title={run.treeSha}>{run.treeSha.slice(0, 8)}</code> ·{" "}
        <time dateTime={run.createdAt}>{runTime(run.createdAt)}</time>
      </p>
      <p>{t("readiness.scope", run.files, run.inspected, run.skipped)}</p>
      {run.actions && (
        <details className="pt-2">
          <summary className="cursor-pointer font-medium text-foreground">{t("readiness.actions", run.actions.length)}</summary>
          <ActionFindings actions={run.actions} />
        </details>
      )}
    </div>
  );
}

export function ActionFindings({ actions }: { actions: ActionFinding[] }) {
  const { t } = useLanguage();
  return (
    <ol className="divide-y text-sm text-muted-foreground">
      {actions.map(({ task, verdict, finding, nextStep, evidence }, index) => (
        <li key={index} className="max-w-prose space-y-1 py-3 last:pb-0">
          <p className="font-medium text-foreground">{task}</p>
          <p><strong className="text-foreground">{t(`readiness.${verdict}`)}</strong> · {finding}</p>
          {nextStep && <p>{t("readiness.next")}: {nextStep}</p>}
          {evidence.map(({ path, start, end }) => (
            <code className="block text-xs" key={path}>{path}:{start}–{end}</code>
          ))}
        </li>
      ))}
    </ol>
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
      detail: check.path ?? t("readiness.missing"),
      tone: check.path ? "good" : "bad",
    })),
  }));
}
