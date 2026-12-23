import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/router";
import { ChevronRightIcon } from "lucide-react";
import { ResultMarkdown } from "@/components/ResultMarkdown";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useLanguage } from "@/lib/language";
import { maxSelectedTools, type McpSelection, type McpTool, type PerformanceReport } from "@/lib/performance";
import type { Score } from "@/lib/scores";

export function McpSetup({ projectId, value, onChange, pending, suite = false }: {
  projectId: string;
  suite?: boolean;
  value: McpSelection | null;
  onChange: (next: McpSelection | null) => void;
  pending: boolean;
}) {
  const { t } = useLanguage();
  const router = useRouter();
  const [catalog, setCatalog] = useState<McpTool[]>([]);
  const [notice, setNotice] = useState("");
  const [loading, setLoading] = useState(false);
  const request = useRef<AbortController | null>(null);
  useEffect(() => () => request.current?.abort(), []);

  function reset(next: McpSelection | null) {
    request.current?.abort();
    setLoading(false);
    setNotice("");
    setCatalog([]);
    onChange(next);
  }

  async function discover() {
    if (!value || loading) return;
    reset({ ...value, tools: [] });
    const controller = new AbortController();
    request.current = controller;
    setLoading(true);
    try {
      const response = await fetch(`/api/projects/${encodeURIComponent(projectId)}/mcp`, {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ url: value.url.trim(), token: value.token.trim(), suite }),
        signal: controller.signal,
      });
      if (controller.signal.aborted) return;
      if (response.status === 401) return void router.replace("/sign-in");
      if (!response.ok) {
        setNotice(response.status === 429 ? "test.limited" : "mcp.failed");
        return;
      }
      const { tools }: { tools: McpTool[] } = await response.json();
      if (controller.signal.aborted) return;
      setCatalog(tools);
      if (!tools.length) setNotice("mcp.empty");
    } catch {
      if (!controller.signal.aborted) setNotice("mcp.failed");
    } finally {
      if (!controller.signal.aborted) setLoading(false);
    }
  }

  return (
    <fieldset className="min-w-0 space-y-3 text-sm" disabled={pending}>
      <label className="flex min-h-9 cursor-pointer items-center gap-2 font-medium">
        <input type="checkbox" className="size-4 accent-foreground" checked={!!value}
          onChange={(event) => reset(event.target.checked ? { url: "", token: "", tools: [] } : null)} />
        {t(suite ? "suite.mcpEnable" : "mcp.enable")}
      </label>
      {value && (
        <>
          <label className="grid gap-1.5">
            {t("mcp.endpoint")}
            <Input placeholder="https://example.com/mcp" inputMode="url" autoComplete="off" spellCheck={false}
              maxLength={2048} value={value.url}
              onChange={(event) => reset({ ...value, url: event.target.value, tools: [] })} />
          </label>
          <label className="grid gap-1.5">
            {t("mcp.token")}
            <Input type="password" autoComplete="off" value={value.token} maxLength={4096}
              onChange={(event) => reset({ ...value, token: event.target.value, tools: [] })} />
          </label>
          <Button type="button" variant="outline" disabled={loading || !value.url.trim() || pending} onClick={discover}>
            {t(loading ? "mcp.loading" : "mcp.discover")}
          </Button>
          {notice && <p role="status">{t(notice)}</p>}
          {catalog.length > 0 && (
            <>
              <p className="text-xs leading-relaxed text-muted-foreground">{t(suite ? "suite.mcpDisclosure" : "mcp.disclosure", maxSelectedTools)}</p>
              <div className="max-h-48 divide-y overflow-y-auto overscroll-contain rounded-md border">
                {catalog.map(({ name, description, fingerprint }) => {
                  const selected = value.tools.includes(fingerprint);
                  return (
                    <label key={fingerprint} className="flex cursor-pointer items-start gap-2 p-3">
                      <input type="checkbox" className="mt-0.5 size-4 shrink-0 accent-foreground"
                        checked={selected} disabled={!selected && value.tools.length >= maxSelectedTools}
                        onChange={() => onChange({ ...value, tools: selected
                          ? value.tools.filter((id) => id !== fingerprint) : [...value.tools, fingerprint] })} />
                      <span className="min-w-0 wrap-anywhere">
                        <code>{name}</code>
                        {description && <span className="mt-1 block text-xs leading-relaxed text-muted-foreground">{description}</span>}
                      </span>
                    </label>
                  );
                })}
              </div>
            </>
          )}
        </>
      )}
    </fieldset>
  );
}

export function McpRerun({ projectId, run, pending, running }: {
  projectId: string;
  run: (selection: McpSelection) => Promise<void>;
  pending: boolean;
  running: boolean;
}) {
  const { t } = useLanguage();
  const [value, setValue] = useState<McpSelection | null>(null);
  return (
    <div className="w-full max-w-xl space-y-3">
      <McpSetup projectId={projectId} value={value} onChange={setValue} pending={pending} />
      {value && (
        <Button type="button" size="sm" disabled={pending || !value.tools.length} onClick={async () => {
          await run(value);
          setValue(null);
        }}>
          {t(running ? "test.creating" : "mcp.run")}
        </Button>
      )}
    </div>
  );
}

export function usePerformanceScore(report?: PerformanceReport): Score | undefined {
  const { t } = useLanguage();
  if (!report?.tasks.length) return;
  const completed = report.tasks.filter((task) => task.outcome === "completed").length;
  return {
    id: "completion", label: t("scores.completion"),
    score: Math.round(100 * completed / report.tasks.length),
    detail: `${report.host} · ${t("mcp.summary", completed, report.tasks.length)}`,
    marks: report.tasks.map(({ task, outcome, calls, durationMs }, index) => ({
      id: String(index), label: task,
      detail: `${t(`mcp.${outcome}`)} · ${t("mcp.calls", calls.length)} · ${durationMs} ms`,
      tone: outcome === "completed" ? "good" : outcome === "blocked" ? "bad" : "quiet",
    })),
  };
}

export function PerformanceResults({ report }: { report: PerformanceReport }) {
  const { t } = useLanguage();
  const score = usePerformanceScore(report);
  return (
    <div className="space-y-2 pb-4 text-sm wrap-anywhere">
      <p className="font-medium">{t("summary.performance")} · {score?.detail}</p>
      {report.tasks.map(({ task, calls }, index) => (
        <details key={index} className="group/calls">
          <summary className="flex cursor-pointer list-none gap-2 py-3 [&::-webkit-details-marker]:hidden">
            <ChevronRightIcon className="mt-0.5 size-4 shrink-0 group-open/calls:rotate-90" aria-hidden="true" />
            <span className="min-w-0 space-y-1">
              <ResultMarkdown inline text={task} />
              <span className="block text-xs text-muted-foreground">{score?.marks[index].detail}</span>
            </span>
          </summary>
          <ol className="divide-y border-t text-xs tabular-nums">
            {calls.map(({ tool, durationMs, ok }, step) => (
              <li key={step} className="flex flex-wrap items-center gap-2 py-2.5">
                <code className="mr-auto">{tool}</code>
                <span className="text-muted-foreground">{t(ok ? "mcp.ok" : "mcp.toolError")} · {durationMs} ms</span>
              </li>
            ))}
          </ol>
        </details>
      ))}
    </div>
  );
}
