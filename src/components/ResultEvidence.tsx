import { ArrowUpRightIcon, FileCode2Icon } from "lucide-react";
import { ResultMarkdown } from "@/components/ResultMarkdown";
import { Badge } from "@/components/ui/badge";
import { useLanguage } from "@/lib/language";
import type { ActionFinding, ReadinessRun } from "@/lib/readiness";
import type { TestTask } from "@/lib/test-tasks";

export function SourceReference({ run, path, start, end }: {
  run: ReadinessRun;
  path: string;
  start?: number;
  end?: number;
}) {
  const { t } = useLanguage();
  const ref = run.commitSha ?? run.branch;
  const range = start && end && end > start;
  const anchor = start ? `#L${start}${range ? `-L${end}` : ""}` : "";
  const file = path.split("/").map(encodeURIComponent).join("/");
  const href = run.repository && ref
    ? `https://github.com/${run.repository}/blob/${encodeURIComponent(ref)}/${file}${anchor}`
    : undefined;
  const content = (
    <>
      <FileCode2Icon className="size-3.5 shrink-0" aria-hidden="true" />
      <code className="min-w-0 wrap-anywhere">
        {path}{start && <span className="font-semibold text-foreground">:{start}{range && `–${end}`}</span>}
      </code>
      {href && <ArrowUpRightIcon className="size-3 shrink-0" aria-hidden="true" />}
    </>
  );
  const style = "inline-flex max-w-full items-center gap-1.5 rounded-sm border bg-background px-2 py-1 text-xs text-muted-foreground";
  if (!href) return <span className={style}>{content}</span>;
  const title = run.commitSha ? `${run.repository} · ${ref}` : t("readiness.branchLink", ref);
  return (
    <a className={`${style} hover:text-foreground hover:underline focus-visible:outline-2`}
      href={href} title={title} target="_blank" rel="noopener noreferrer">
      {content}
    </a>
  );
}

const tones = {
  supported: "bg-score-good",
  partial: "bg-score-mid",
  blocked: "bg-score-low",
  unknown: "bg-muted-foreground",
  not_applicable: "bg-muted-foreground",
};

function Finding({ action, run, category }: { action: ActionFinding; run: ReadinessRun; category?: string }) {
  const { t } = useLanguage();
  return (
    <div className="min-w-0 space-y-2 text-sm text-muted-foreground">
      <div className="flex flex-wrap items-center gap-2">
        {category && <span className="font-medium text-foreground">{t(`scores.${category}`)}</span>}
        <span className="inline-flex items-center gap-1.5 text-xs font-medium">
          <span aria-hidden="true" className={`size-1.5 rounded-full ${tones[action.verdict]}`} />
          {t(`readiness.${action.verdict}`)}
        </span>
      </div>
      <ResultMarkdown text={action.finding} />
      {action.evidence.length > 0 && (
        <div className="flex flex-wrap gap-1.5">
          {action.evidence.map((source) => (
            <SourceReference key={`${source.path}:${source.start}`} run={run} {...source} />
          ))}
        </div>
      )}
      {action.nextStep && (
        <div className="space-y-0.5">
          <p className="text-xs font-semibold text-foreground">{t("readiness.next")}</p>
          <ResultMarkdown text={action.nextStep} />
        </div>
      )}
    </div>
  );
}

export function ActionFindings({ actions, run }: { actions: ActionFinding[]; run: ReadinessRun }) {
  return (
    <ol className="divide-y text-sm">
      {actions.map((action, index) => (
        <li key={index} className="space-y-2 py-4 last:pb-0">
          <div className="font-medium text-foreground"><ResultMarkdown text={action.task} /></div>
          <Finding action={action} run={run} />
        </li>
      ))}
    </ol>
  );
}

export function RunTasks({ tasks, run }: { tasks: TestTask[]; run: ReadinessRun | null }) {
  const { t } = useLanguage();
  const visible = tasks.filter(({ kind }) => kind !== "performance" || !run?.performance);
  if (!visible.length) return null;
  // Codebase findings use the order of the codebase tasks, even in mixed tests.
  const codebase = tasks.filter(({ kind }) => kind === "codebase");
  const savedOnly = codebase.length > 0 && !run?.actions?.length && !run?.metrics.some((m) => m.actions?.length);
  return (
    <div className="mb-4 text-sm">
      <ol className="divide-y">
        {visible.map((item, index) => {
          const position = codebase.indexOf(item);
          const findings = run?.metrics.flatMap(({ id, actions }) => {
            const action = actions?.[position];
            return action?.task === item.task ? [{ id, action }] : [];
          }) ?? [];
          const reviewed = findings.length > 0 || (position >= 0 && run?.actions?.some((a) => a.task === item.task));
          return (
            <li key={index} className="flex gap-3 py-3.5 first:pt-1 last:pb-0">
              <span className="mt-0.5 font-mono text-xs text-muted-foreground" aria-hidden="true">
                {String(index + 1).padStart(2, "0")}
              </span>
              <div className="min-w-0 flex-1 space-y-2">
                <ResultMarkdown text={item.task} />
                <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                  {t(`test.${item.kind}`)}
                  {!reviewed && <Badge variant="outline" className="rounded-sm text-muted-foreground">{t("test.savedOnly")}</Badge>}
                </div>
                {run && findings.map(({ id, action }) => (
                  <div key={id} className="border-t pt-3 pb-1">
                    <Finding run={run} category={id} action={action} />
                  </div>
                ))}
              </div>
            </li>
          );
        })}
      </ol>
      {savedOnly && (
        <p className="mt-3 text-xs leading-relaxed text-muted-foreground">{t("readiness.savedTasks")}</p>
      )}
    </div>
  );
}
