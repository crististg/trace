import type { ReactNode } from "react";
import dynamic from "next/dynamic";
import Link from "next/link";
import {
  ArrowRightIcon, ChartNoAxesColumnIcon, CircleCheckIcon, ChevronRightIcon,
  CircleDotIcon, CircleMinusIcon, CircleXIcon, type LucideIcon,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { ReadinessInfo, useReadinessScores, type ReadinessScore } from "@/components/Readiness";
import { ActionFindings, SourceReference } from "@/components/ResultEvidence";
import { ResultMarkdown } from "@/components/ResultMarkdown";
import { useLanguage } from "@/lib/language";
import { readinessCategories, type ReadinessRun } from "@/lib/readiness";
import { scoreTone, type Score } from "@/lib/scores";

export type ProjectSection = "issues" | "analysis";

const IssueMetal = dynamic(() => import("@/components/IssueMetal"), { ssr: false });

const sampleIssues = [
  { priority: "critical", title: "checkout", category: "completion" },
  { priority: "high", title: "quantity", category: "understandability" },
  { priority: "medium", title: "missingPage", category: "sitemap" },
] as const;

function SummaryPanel({ title, href, icon: Icon, note, children }: {
  title: string;
  href: string;
  icon: LucideIcon;
  note?: string;
  children: ReactNode;
}) {
  return (
    <Card className="gap-0 py-0">
      <Link
        href={href}
        className="group flex min-h-12 w-full items-center justify-between gap-3 px-4 focus-visible:outline-2 focus-visible:-outline-offset-2"
      >
        <h2 className="m-0! flex items-center gap-2 text-base group-hover:underline">
          <Icon className="size-4 shrink-0" aria-hidden="true" />
          {title}
          <ArrowRightIcon className="size-4 shrink-0" aria-hidden="true" />
        </h2>
        {note && <span className="text-right text-xs font-medium text-muted-foreground">{note}</span>}
      </Link>
      <div className="border-t border-border">{children}</div>
    </Card>
  );
}

function MetricValue({ score }: { score?: number }) {
  const { t } = useLanguage();
  if (score === undefined) {
    return <span className="text-right text-xs text-muted-foreground">{t("summary.notTested")}</span>;
  }

  return (
    <>
      <span aria-hidden="true" className="hidden h-1 w-16 overflow-hidden rounded-full bg-foreground/6 dark:bg-border @xs:block @sm:w-24">
        <span className="block h-full" style={{ width: `${score}%`, backgroundColor: `var(--score-${scoreTone(score)}-fill)` }} />
      </span>
      <span className="w-8 text-right font-semibold tabular-nums">
        <span aria-hidden="true">{score}</span>
        <span className="sr-only">{t("score.outOf", score)}</span>
      </span>
    </>
  );
}

function IssueRow({ issue, detailed, index }: { issue: (typeof sampleIssues)[number]; detailed: boolean; index: number }) {
  const { t } = useLanguage();
  const { priority, title, category } = issue;

  return (
    <li className="isolate flex gap-3 pl-4">
      <div className="flex min-w-0 flex-1 flex-col gap-1 py-3">
        <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
          <span className="font-medium">{t(`summary.${title}`)}</span>
          <span className="text-xs text-muted-foreground">{t(`scores.${category}`)}</span>
        </div>
        {detailed && (
          <span className="max-w-prose text-sm text-muted-foreground">
            {t(`summary.${title}Fix`)}
          </span>
        )}
      </div>
      <span role="img" className="issue-accent" data-priority={priority} aria-label={t(`summary.${priority}`)}>
        <IssueMetal index={index} />
      </span>
    </li>
  );
}

function IssueList({ detailed = false, readiness }: { detailed?: boolean; readiness?: ReadinessRun | null }) {
  const { t } = useLanguage();
  const scores = useReadinessScores(readiness);
  if (readiness !== undefined) {
    const issues = scores?.filter((metric) => metric.score < 100).sort((a, b) => a.score - b.score);
    if (!issues?.length) {
      return <p className="p-4 text-sm text-muted-foreground">{t(readiness ? "readiness.clear" : "readiness.empty")}</p>;
    }
    return (
      <ol className="divide-y divide-border">
        {issues.map((metric, index) => (
          <li key={metric.id} className="isolate flex gap-3 pl-4">
            <div className="min-w-0 flex-1 space-y-1 py-3">
              <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
                <span className="font-medium">{t(`readiness.fix${metric.id}`)}</span>
                <span className="text-xs text-muted-foreground">{metric.label}</span>
              </div>
              {detailed && (
                <p className="text-sm text-muted-foreground">
                  {t("readiness.missing")}: {metric.marks.filter((mark) => mark.tone === "bad").map((mark) => mark.label).join(", ")}
                </p>
              )}
            </div>
            <span aria-hidden="true" className="issue-accent" data-priority={metric.score === 0 ? "high" : "medium"}>
              <IssueMetal index={index} />
            </span>
          </li>
        ))}
      </ol>
    );
  }
  return (
    <ol className="divide-y divide-border">
      {sampleIssues.map((issue, index) => (
        <IssueRow key={issue.title} issue={issue} detailed={detailed} index={index} />
      ))}
    </ol>
  );
}

const markIcons = { good: CircleCheckIcon, bad: CircleXIcon, quiet: CircleMinusIcon };

function MetricRow({ id, metric, run, showActions = true }: {
  id: string;
  metric?: ReadinessScore;
  run?: ReadinessRun | null;
  showActions?: boolean;
}) {
  const { t } = useLanguage();
  const checks = run?.metrics.find((entry) => entry.id === id)?.checks;
  return (
    <details className="group/metric">
      <summary className="flex min-h-12 list-none items-center gap-2 rounded-md py-2 text-muted-foreground hover:text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 group-open/metric:text-foreground [&::-webkit-details-marker]:hidden">
        <ChevronRightIcon className="size-4 shrink-0 group-open/metric:rotate-90" aria-hidden="true" />
        <span className="min-w-0 flex-1 wrap-anywhere font-medium">{t(`scores.${id}`)}</span>
        <span className="flex items-center gap-3 text-foreground">
          <MetricValue score={metric?.score} />
        </span>
      </summary>
      <div className="space-y-3 pb-4 text-sm leading-relaxed wrap-anywhere sm:pl-6">
        <p className="max-w-prose text-muted-foreground">{t(`questions.${id}`)}</p>
        {metric && (
          <>
            <p className="text-xs font-semibold tabular-nums">{metric.detail}</p>
            <ul className="divide-y">
              {metric.marks.map((mark) => {
                const Icon = markIcons[mark.tone];
                const source = checks?.find((check) => check.id === mark.id);
                return (
                  <li key={mark.id} className="flex items-start gap-2.5 py-3 first:pt-0 last:pb-0">
                    <Icon
                      aria-hidden="true"
                      className="mt-0.5 size-4 shrink-0 text-muted-foreground data-[tone=good]:text-score-good data-[tone=bad]:text-score-low"
                      data-tone={mark.tone}
                    />
                    <div className="min-w-0 flex-1">
                      <div className="font-medium">
                        {source ? mark.label : <ResultMarkdown text={mark.label} />}
                      </div>
                      <p className="mt-0.5 max-w-prose text-[0.8125rem] text-muted-foreground">{mark.detail}</p>
                      {run && source?.path && (
                        <div className="mt-2 flex">
                          <SourceReference run={run} path={source.path} start={source.line} />
                        </div>
                      )}
                    </div>
                  </li>
                );
              })}
            </ul>
            {showActions && run && metric.actions?.length ? (
              <div className="border-t pt-3">
                <p className="font-medium">{t("readiness.actions", metric.actions.length)}</p>
                <ActionFindings actions={metric.actions} run={run} />
              </div>
            ) : null}
          </>
        )}
      </div>
    </details>
  );
}

export function ReadinessBreakdown({ run }: { run: ReadinessRun }) {
  const scores = useReadinessScores(run);
  return (
    <div className="divide-y divide-border">
      {scores?.map((metric) => <MetricRow key={metric.id} id={metric.id} metric={metric} run={run} showActions={false} />)}
    </div>
  );
}

function AnalysisMetrics({ metrics, detailed = false, readiness, action }: {
  metrics?: Score[];
  detailed?: boolean;
  readiness?: ReadinessRun | null;
  action?: ReactNode;
}) {
  const { t } = useLanguage();
  const readinessScores = useReadinessScores(readiness);
  const groups = [
    { title: "performance", scores: metrics, ids: detailed
      ? ["discoverability", "understandability", "completion", "efficiency", "safety"]
      : ["discoverability", "completion", "efficiency"] },
    { title: "readiness", scores: readinessScores, ids: readinessCategories },
  ];
  const Heading = detailed ? "h2" : "h3";
  return (
    <div className="grid divide-y divide-border @3xl:grid-cols-2 @3xl:divide-x @3xl:divide-y-0">
      {groups.map(({ title, ids, scores }) => (
        <div key={title} className="min-w-0 p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <Heading className="m-0! font-sans! text-sm font-semibold! tracking-normal!">{t(`summary.${title}`)}</Heading>
            {title === "readiness" && action}
          </div>
          {title === "readiness" && action && (
            <div className="mt-2 space-y-2">
              {readiness && <ReadinessInfo run={readiness} />}
              {(detailed || !readiness) && <p className="text-xs leading-relaxed text-muted-foreground">{t("readiness.description")}</p>}
            </div>
          )}
          {detailed ? (
            <div className="mt-2 divide-y divide-border">
              {ids.map((id) => (
                <MetricRow key={id} id={id} metric={scores?.find((metric) => metric.id === id)} run={title === "readiness" ? readiness : null} />
              ))}
            </div>
          ) : (
            <dl className="mt-3 grid gap-2.5">
              {ids.map((id) => (
                <div key={id} className="grid grid-cols-[1fr_auto] items-center gap-x-3 gap-y-1">
                  <dt className="min-w-0 wrap-anywhere text-muted-foreground">{t(`scores.${id}`)}</dt>
                  <dd className="flex items-center gap-3">
                    <MetricValue score={scores?.find((metric) => metric.id === id)?.score} />
                  </dd>
                </div>
              ))}
            </dl>
          )}
        </div>
      ))}
    </div>
  );
}

export default function ProjectSummary({ projectPath, section, scores, readiness, action, children }: {
  projectPath: string;
  section?: ProjectSection;
  scores?: Score[];
  readiness?: ReadinessRun | null;
  action?: ReactNode;
  children?: ReactNode;
}) {
  const { t } = useLanguage();
  const issueNote = readiness === undefined ? t("summary.examples") : t("summary.readiness");
  const analysis = <AnalysisMetrics metrics={scores} detailed={section === "analysis"} readiness={readiness} action={action} />;

  if (section) {
    const sibling = section === "issues" ? "analysis" : "issues";
    const note = section === "issues" ? issueNote : undefined;
    return (
      <>
        <div className="project-page-head flex-wrap">
          <div>
            <h1>{t(`summary.${section}`)}</h1>
            {note && <p>{note}</p>}
          </div>
          <Button variant="ghost" nativeButton={false} render={<Link href={`${projectPath}/${sibling}`} />}>
            {t(`summary.${sibling}`)}
            <ArrowRightIcon data-icon="inline-end" aria-hidden="true" />
          </Button>
        </div>
        <Card className="@container gap-0 py-0">
          {section === "issues" ? <IssueList detailed readiness={readiness} /> : analysis}
        </Card>
        {section === "analysis" && children}
      </>
    );
  }

  return (
    <div className="@container flex min-w-0 flex-col gap-4">
      <SummaryPanel href={`${projectPath}/issues`} title={t("summary.issues")} icon={CircleDotIcon} note={issueNote}>
        <IssueList readiness={readiness} />
      </SummaryPanel>
      <SummaryPanel href={`${projectPath}/analysis`} title={t("summary.analysis")} icon={ChartNoAxesColumnIcon}>
        {analysis}
        {children && (
          <details className="group/run border-t border-border px-4 open:pb-4">
            <summary className="flex list-none items-center gap-2 py-3 font-medium [&::-webkit-details-marker]:hidden">
              {t("summary.runDetails")}
              <ChevronRightIcon className="size-4 group-open/run:rotate-90" aria-hidden="true" />
            </summary>
            {children}
          </details>
        )}
      </SummaryPanel>
    </div>
  );
}
