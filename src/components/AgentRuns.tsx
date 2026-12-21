import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/router";
import { ChevronRightIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { useLanguage } from "@/lib/language";

type Step = { action: string; target?: string; result: string; url: string };
type Run = {
  id: string; batch_id: string; position: number; task: string; site_url: string;
  status: "queued" | "running" | "passed" | "failed" | "error";
  model: string | null; answer: string | null; error: string | null; created_at: string; steps?: Step[];
};
export type AgentTest = { testId: string; label: string; tasks: number };

const pendingStatus = new Set(["queued", "running"]);

/** Site URL, start control and results for Agent performance tasks, which the runner executes. */
export default function AgentRuns({ projectId, tests }: { projectId: string; tests: AgentTest[] }) {
  const { t } = useLanguage();
  const router = useRouter();
  const [siteUrl, setSiteUrl] = useState<string | null>(null);
  const [draft, setDraft] = useState("");
  const [runs, setRuns] = useState<Run[]>([]);
  const [testId, setTestId] = useState(tests[0]?.testId ?? "");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  const [details, setDetails] = useState<Record<string, Step[]>>({});
  const mounted = useRef(true);
  useEffect(() => () => { mounted.current = false; }, []);

  const call = useCallback(async (body: object) => {
    const response = await fetch(`/api/projects/${encodeURIComponent(projectId)}/agent-runs`, {
      method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body),
    });
    if (response.status === 401) void router.replace("/sign-in");
    return response;
  }, [projectId, router]);

  const refresh = useCallback(async () => {
    const response = await call({ action: "settings" }).catch(() => null);
    if (!response?.ok || !mounted.current) return;
    const data: { siteUrl: string | null; runs: Run[] } = await response.json();
    setSiteUrl(data.siteUrl);
    setDraft((current) => current || data.siteUrl || "");
    setRuns(data.runs);
  }, [call]);

  useEffect(() => { void refresh(); }, [refresh]);

  const pending = runs.some((run) => pendingStatus.has(run.status));
  useEffect(() => {
    if (!pending) return;
    const timer = setInterval(() => void refresh(), 3000);
    return () => clearInterval(timer);
  }, [pending, refresh]);

  const batches = useMemo(() => {
    const groups = new Map<string, Run[]>();
    for (const run of runs) groups.set(run.batch_id, [...(groups.get(run.batch_id) ?? []), run]);
    return [...groups.values()].slice(0, 5).map((items) => items.sort((a, b) => a.position - b.position));
  }, [runs]);

  async function saveSite() {
    setBusy(true);
    setNotice("");
    try {
      const response = await call({ action: "site", siteUrl: draft.trim() });
      if (!response.ok) return setNotice(response.status === 400 ? "agent.invalidUrl" : "agent.failed");
      const data: { siteUrl: string | null } = await response.json();
      setSiteUrl(data.siteUrl);
      setDraft(data.siteUrl ?? "");
    } catch {
      setNotice("agent.failed");
    } finally {
      setBusy(false);
    }
  }

  async function start() {
    setBusy(true);
    setNotice("");
    try {
      const response = await call({ action: "start", testId });
      if (!response.ok) {
        const reason = (await response.json().catch(() => ({}))).error;
        setNotice(response.status === 429 ? "test.limited" : response.status === 503 ? "agent.noModel"
          : reason === "pending" ? "agent.pending" : reason === "site_url" ? "agent.needUrl" : "agent.failed");
        return;
      }
      await refresh();
    } catch {
      setNotice("agent.failed");
    } finally {
      setBusy(false);
    }
  }

  async function loadSteps(batchId: string, runId: string) {
    if (details[runId]) return;
    const response = await call({ action: "status", batchId }).catch(() => null);
    if (!response?.ok) return;
    const data: { runs: Run[] } = await response.json();
    setDetails((current) => ({
      ...current, ...Object.fromEntries(data.runs.map((run) => [run.id, run.steps ?? []])),
    }));
  }

  return (
    <Card aria-labelledby="agent-runs-title" className="gap-0 py-0">
      <div className="border-b px-4 py-3">
        <h2 id="agent-runs-title" className="m-0! text-base">{t("agent.title")}</h2>
        <p className="mt-1 text-xs leading-relaxed text-muted-foreground">{t("agent.description")}</p>
      </div>
      <div className="grid gap-3 px-4 py-3 text-sm">
        <form className="flex flex-wrap items-end gap-2" onSubmit={(event) => { event.preventDefault(); void saveSite(); }}>
          <label className="grid min-w-64 flex-1 gap-1.5">
            {t("agent.siteUrl")}
            <Input placeholder="https://example.com" inputMode="url" autoComplete="off" spellCheck={false}
              maxLength={2048} value={draft} onChange={(event) => setDraft(event.target.value)} />
          </label>
          <Button type="submit" variant="outline" disabled={busy || draft.trim() === (siteUrl ?? "")}>
            {t("agent.save")}
          </Button>
        </form>
        {tests.length ? (
          <div className="flex flex-wrap items-end gap-2">
            <label className="grid min-w-64 flex-1 gap-1.5">
              {t("agent.test")}
              <select className="h-9 rounded-md border bg-transparent px-2" value={testId}
                onChange={(event) => setTestId(event.target.value)}>
                {tests.map((test) => (
                  <option key={test.testId} value={test.testId}>{test.label} · {t("test.taskCount", test.tasks)}</option>
                ))}
              </select>
            </label>
            <Button type="button" disabled={busy || pending || !siteUrl || !testId} onClick={() => void start()}>
              {t(pending ? "agent.running" : "agent.run")}
            </Button>
          </div>
        ) : <p className="text-muted-foreground">{t("agent.noTasks")}</p>}
        {notice && <p role="status">{t(notice)}</p>}
      </div>
      {batches.map((batch) => (
        <ol key={batch[0].batch_id} className="divide-y border-t px-4">
          <li className="py-2 text-xs text-muted-foreground">
            <time dateTime={batch[0].created_at}>{new Date(batch[0].created_at).toLocaleString()}</time>
            {` · ${batch[0].site_url}`}{batch.find((run) => run.model)?.model ? ` · ${batch.find((run) => run.model)?.model}` : ""}
          </li>
          {batch.map((run) => (
            <li key={run.id}>
              <details className="group/run" onToggle={(event) => {
                if ((event.target as HTMLDetailsElement).open) void loadSteps(run.batch_id, run.id);
              }}>
                <summary className="flex min-h-11 list-none items-center gap-3 py-2 [&::-webkit-details-marker]:hidden">
                  <ChevronRightIcon className="size-4 shrink-0 group-open/run:rotate-90" aria-hidden="true" />
                  <span className="min-w-0 flex-1 truncate">{run.task}</span>
                  <span className="shrink-0 text-xs font-medium" data-status={run.status}>{t(`agent.status.${run.status}`)}</span>
                </summary>
                <div className="space-y-2 pb-3 pl-7 text-xs">
                  {(run.answer || run.error) && <p className="whitespace-pre-wrap wrap-anywhere">{run.answer ?? run.error}</p>}
                  {details[run.id]?.length ? (
                    <ol className="list-decimal space-y-1 pl-5 text-muted-foreground">
                      {details[run.id].map((step, index) => (
                        <li key={index} className="wrap-anywhere">
                          <code>{step.action}</code>{step.target && ` ${step.target}`} · {step.result}
                        </li>
                      ))}
                    </ol>
                  ) : null}
                </div>
              </details>
            </li>
          ))}
        </ol>
      ))}
    </Card>
  );
}
