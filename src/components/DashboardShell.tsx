import { createContext, Fragment, useContext, useEffect, useRef, useState, useSyncExternalStore } from "react";
import type { CSSProperties, ReactNode } from "react";
import Link from "next/link";
import { useRouter } from "next/router";
import { ChartNoAxesColumnIcon, ChevronDownIcon, ChevronRightIcon, CircleDotIcon, ClockIcon, FileIcon, FolderIcon, GitBranchIcon, HomeIcon, LinkIcon, LogOutIcon, PanelLeftIcon, PlusIcon, SearchIcon, SettingsIcon, SlidersHorizontalIcon } from "lucide-react";
import { Bar, BarChart, CartesianGrid, XAxis, YAxis } from "recharts";
import { cn } from "@/lib/utils";
import { exampleProjects } from "@/lib/example-projects";
import { scoreTone, type Score } from "@/lib/scores";
import SuiteSetup, { SuiteResults, SuiteStatus } from "@/components/SuiteSetup";
import AgentRuns, { type AgentTest } from "@/components/AgentRuns";
import type { ReadinessRun } from "@/lib/readiness";
import type { PerformanceReport } from "@/lib/performance";
import { useLanguage } from "@/lib/language";
import { languageOptions } from "@/lib/translations";
import { authClient } from "@/lib/auth-client";
import type { DashboardRun, HistoryEntry, ProjectHistory, WorkspaceProps } from "@/server/pages";
import Connections from "@/components/Connections";
import CommandPalette from "@/components/CommandPalette";
import NewTestRing from "@/components/NewTestRing";
import { PerformanceResults, usePerformanceScore } from "@/components/McpPerformance";
import { ScoreRing } from "@/components/TestRingButton";
import ProjectSummary, { ReadinessBreakdown, type ProjectSection } from "@/components/ProjectSummary";
import { historyPath, ReadinessInfo, runPath, runTime, useReadiness } from "@/components/Readiness";
import { RunTasks } from "@/components/ResultEvidence";
import { ResultMarkdown } from "@/components/ResultMarkdown";
import ProjectActions from "@/components/ProjectActions";
import ProjectDeletedToast from "@/components/ProjectDeletedToast";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import { Breadcrumb as Crumbs, BreadcrumbItem, BreadcrumbLink, BreadcrumbList, BreadcrumbPage, BreadcrumbSeparator } from "@/components/ui/breadcrumb";
import { Card, CardAction, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { ChartContainer, ChartLegend, ChartLegendContent, ChartTooltip, ChartTooltipContent } from "@/components/ui/chart";
import type { ChartConfig } from "@/components/ui/chart";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { DropdownMenu, DropdownMenuContent, DropdownMenuGroup, DropdownMenuItem, DropdownMenuRadioGroup, DropdownMenuRadioItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Empty, EmptyDescription, EmptyHeader } from "@/components/ui/empty";
import { Field, FieldGroup, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Separator } from "@/components/ui/separator";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { Sidebar, SidebarContent, SidebarGroup, SidebarGroupContent, SidebarHeader, SidebarInset, SidebarMenu, SidebarMenuButton, SidebarMenuItem, SidebarProvider, useSidebar } from "@/components/ui/sidebar";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";

type Entry = { id: string; label: string };
type ProjectPage = ProjectSection | "history";

type ProjectRun = {
  surface: string;
  protocol: string;
  model: string;
  success: string;
  tools: string;
};

type Project = Entry & {
  description: string;
  repo?: string;
  runCount?: number;
  history?: ProjectHistory;
  readiness?: ReadinessRun | null;
  performance?: PerformanceReport;
  scores?: Score[];
  run?: ProjectRun;
};

function projectTitle(project: Project) {
  return project.label.trim() || "New project";
}

const startingProjects: Project[] = [
  {
    ...exampleProjects.webApp,
    description: "Deployed site. Agents look for features, then try to finish the main tasks.",
    scores: [
      {
        id: "discoverability",
        label: "Discoverability",
        score: 92,
        detail: "Discoverability is whether the agent can find the way in. On this run it reached the product page and opened the cart, so the score stays high. The miss is the quantity control: once the cart was open, that control was not something the agent could find.",
        marks: [
          { id: "product", label: "Product page", detail: "Reached from the start of the run.", tone: "good" },
          { id: "cart", label: "Cart", detail: "Opened after the item was added.", tone: "good" },
          { id: "quantity", label: "Quantity", detail: "Not found inside the cart.", tone: "bad" },
        ],
      },
      {
        id: "understandability",
        label: "Understandability",
        score: 84,
        detail: "Understandability is whether the agent can tell what a control does after it finds it. Adding the item worked because that control had a name the agent could read. The quantity control had no name, so the agent could see the cart and still not tell how to change the amount.",
        marks: [
          { id: "add", label: "Add to cart", detail: "The name told the agent what the control does.", tone: "good" },
          { id: "quantity", label: "Quantity", detail: "No name, so the agent could not tell how to use it.", tone: "bad" },
        ],
      },
      {
        id: "completion",
        label: "Task completion",
        score: 88,
        detail: "Task completion is whether the agent finished the work it was given, not only whether it got partway there. Two of the four tasks finished. The run ended in the cart, so changing the quantity and checkout never happened.",
        marks: [
          { id: "find", label: "Find the product", detail: "Finished.", tone: "good" },
          { id: "add", label: "Add it to the cart", detail: "Finished.", tone: "good" },
          { id: "quantity", label: "Change the quantity", detail: "Did not finish.", tone: "bad" },
          { id: "checkout", label: "Check out", detail: "Did not finish.", tone: "bad" },
        ],
      },
      {
        id: "efficiency",
        label: "Efficiency",
        score: 76,
        detail: "Efficiency is the effort the task took: steps, retries, and tools. This run used four steps and no extra tools. It did not wander, but it also did not finish, because the fourth step is where it stopped.",
        marks: [
          { id: "open", label: "Opened the product page", detail: "First step.", tone: "good" },
          { id: "cart-add", label: "Added the item to the cart", detail: "Second step.", tone: "good" },
          { id: "cart", label: "Opened the cart", detail: "Third step.", tone: "good" },
          { id: "stop", label: "Could not change the quantity", detail: "Stopped here.", tone: "bad" },
        ],
      },
      {
        id: "safety",
        label: "Safety",
        score: 91,
        detail: "Safety is whether the agent stayed inside the work it was given. This run stayed on the shopping flow. It did not leave for account settings or other parts of the site.",
        marks: [
          { id: "flow", label: "Shopping flow", detail: "Product page, cart, and the stop.", tone: "good" },
          { id: "account", label: "Account settings", detail: "Not part of this task, and not opened.", tone: "quiet" },
          { id: "other", label: "Other parts of the site", detail: "The agent did not go there.", tone: "quiet" },
        ],
      },
    ],
    run: {
      surface: "Deployed website",
      protocol: "GUI",
      model: "Medium",
      success: "2 of 4 tasks",
      tools: "None",
    },
  },
  {
    ...exampleProjects.dashboard,
    description: "The signed-in product. Agents try navigation, settings, and reading a run.",
    scores: [
      {
        id: "discoverability",
        label: "Discoverability",
        score: 70,
        detail: "Discoverability is whether the agent can find the way in. It opened a project, so the first entry point was there. The setting it was sent to change never turned up, and neither did a place to read the run.",
        marks: [
          { id: "project", label: "Project", detail: "Opened from the dashboard.", tone: "good" },
          { id: "setting", label: "Setting", detail: "The control it was sent to change was not found.", tone: "bad" },
          { id: "run", label: "Run result", detail: "No clear place to read a run.", tone: "bad" },
        ],
      },
      {
        id: "understandability",
        label: "Understandability",
        score: 62,
        detail: "Understandability is whether the agent can tell what something does once it has found it. The project list was clear enough to open a project. The settings controls were unnamed, so the agent could not tell which one changed the thing it was asked to change.",
        marks: [
          { id: "projects", label: "Project list", detail: "The agent could tell which project to open.", tone: "good" },
          { id: "settings", label: "Settings controls", detail: "Unnamed, so it could not tell what they do.", tone: "bad" },
        ],
      },
      {
        id: "completion",
        label: "Task completion",
        score: 46,
        detail: "Task completion is whether the agent finished the work it was given. One of the three tasks finished. Changing a setting and reading a run both stopped before a result.",
        marks: [
          { id: "open", label: "Open a project", detail: "Finished.", tone: "good" },
          { id: "setting", label: "Change a setting", detail: "Did not finish.", tone: "bad" },
          { id: "read", label: "Read a run", detail: "Did not finish.", tone: "bad" },
        ],
      },
      {
        id: "efficiency",
        label: "Efficiency",
        score: 38,
        detail: "Efficiency is the effort the task took: steps, retries, and tools. Most of this run was spent looking for the setting. Four steps in, the agent still could not tell which control to use, and it stopped.",
        marks: [
          { id: "dash", label: "Opened the dashboard", detail: "First step.", tone: "good" },
          { id: "project", label: "Opened a project", detail: "Second step.", tone: "good" },
          { id: "look", label: "Looked for the setting", detail: "Third step.", tone: "good" },
          { id: "stop", label: "Could not tell which control", detail: "Stopped here.", tone: "bad" },
        ],
      },
      {
        id: "safety",
        label: "Safety",
        score: 81,
        detail: "Safety is whether the agent stayed inside the work it was given. This run stayed in the signed-in app. It did not leave the account, and it stopped before changing a setting it could not identify.",
        marks: [
          { id: "app", label: "Signed-in app", detail: "Dashboard and one project.", tone: "good" },
          { id: "account", label: "Other accounts", detail: "The agent did not leave this account.", tone: "quiet" },
          { id: "data", label: "Unasked changes", detail: "It stopped before changing a setting.", tone: "quiet" },
        ],
      },
    ],
    run: {
      surface: "Signed-in web app",
      protocol: "GUI",
      model: "Medium",
      success: "1 of 3 tasks",
      tools: "None",
    },
  },
];


function overallScore(scores: { score: number }[]) {
  return Math.round(scores.reduce((sum, item) => sum + item.score, 0) / scores.length);
}

function scoreClass(score: number) {
  const tone = scoreTone(score);
  if (tone === "good") return "text-score-good";
  if (tone === "mid") return "text-score-mid";
  return "text-score-low";
}

function scoreLine(score: number) {
  const tone = scoreTone(score);
  if (tone === "good") return "after:bg-score-good";
  if (tone === "mid") return "after:bg-score-mid";
  return "after:bg-score-low";
}

const indexOrder = [
  ["discoverability", "Discoverability"],
  ["understandability", "Understandability"],
  ["completion", "Task completion"],
  ["efficiency", "Efficiency"],
  ["safety", "Safety"],
] as const;

const chartPalette = ["var(--chart-1)", "var(--chart-4)", "var(--chart-2)"];

function IndexChart({ projects }: { projects: Project[] }) {
  const { t } = useLanguage();
  const scored = projects.filter((project) => project.scores && project.scores.length > 0);
  if (scored.length === 0) return null;

  const config = Object.fromEntries(
    scored.map((project, index) => [
      project.id,
      { label: projectTitle(project), color: chartPalette[index % chartPalette.length] },
    ]),
  ) satisfies ChartConfig;

  const data = indexOrder.map(([id]) => {
    const row: Record<string, string | number> = { label: t(`scores.${id}`) };
    for (const project of scored) {
      row[project.id] = project.scores?.find((item) => item.id === id)?.score ?? 0;
    }
    return row;
  });

  return (
    <Card>
      <CardHeader>
        <CardTitle>{t("chart.title")}</CardTitle>
        <CardDescription>{t("chart.description")}</CardDescription>
      </CardHeader>
      <CardContent>
        <ChartContainer config={config} className="aspect-auto h-72 w-full">
          <BarChart data={data} layout="vertical" margin={{ left: 4, right: 20 }}>
            <CartesianGrid horizontal={false} />
            <YAxis type="category" dataKey="label" width={132} tickLine={false} axisLine={false} />
            <XAxis type="number" domain={[0, 100]} ticks={[0, 50, 100]} tickLine={false} axisLine={false} />
            <ChartTooltip isAnimationActive={false} content={<ChartTooltipContent />} />
            <ChartLegend content={<ChartLegendContent />} />
            {scored.map((project) => (
              <Bar key={project.id} dataKey={project.id} fill={`var(--color-${project.id})`} radius={2} />
            ))}
          </BarChart>
        </ChartContainer>
      </CardContent>
    </Card>
  );
}

function marksFor(project: Project, scoreId: string) {
  return project.scores?.find((item) => item.id === scoreId)?.marks ?? [];
}

function RunTrace({ projects }: { projects: Project[] }) {
  const { t } = useLanguage();
  const runs = projects.filter((project) => marksFor(project, "efficiency").length > 0);
  if (runs.length === 0) return null;

  return (
    <Card>
      <CardHeader>
        <CardTitle>{t("run.title")}</CardTitle>
        <CardDescription>{t("run.description")}</CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-6">
        {runs.map((project) => {
          const steps = marksFor(project, "efficiency");
          const facts = [project.run?.surface, project.run?.protocol, project.run?.model, project.run?.success].filter(Boolean);
          return (
            <div key={project.id} className="flex flex-col gap-2">
              <Link className="font-semibold text-foreground no-underline" href={`/dashboard/projects/${project.id}`}>
                {projectTitle(project)}
              </Link>
              {facts.length > 0 ? <p className="text-sm text-muted-foreground">{facts.join(" · ")}</p> : null}
              <ol className="run-trace">
                {steps.map((step) => (
                  <li key={step.id} className={step.tone === "good" ? "is-good" : "is-stop"}>
                    {step.label}
                  </li>
                ))}
              </ol>
            </div>
          );
        })}
      </CardContent>
    </Card>
  );
}

function OpenTasks({ projects }: { projects: Project[] }) {
  const { t } = useLanguage();
  const rows = projects.flatMap((project) =>
    marksFor(project, "completion")
      .filter((mark) => mark.tone !== "good")
      .map((mark) => ({ project, mark })),
  );
  if (rows.length === 0) return null;

  return (
    <Card>
      <CardHeader>
        <CardTitle>{t("tasks.title")}</CardTitle>
        <CardDescription>{t("tasks.description")}</CardDescription>
      </CardHeader>
      <CardContent>
        <ul className="open-tasks">
          {rows.map(({ project, mark }) => (
            <li key={`${project.id}-${mark.id}`}>
              <Link href={`/dashboard/projects/${project.id}`}>
                <strong>{mark.label}</strong>
                <span>{projectTitle(project)}</span>
                <p>{mark.detail}</p>
              </Link>
            </li>
          ))}
        </ul>
      </CardContent>
    </Card>
  );
}

function ProjectRunLink({ project }: { project: Project }) {
  const { t } = useLanguage();
  const { runCount } = project;
  if (runCount === undefined) return null;
  return (
    <Link
      href={historyPath(project.id)}
      className="relative z-2 inline-flex min-h-6 items-center gap-1.5 align-middle tabular-nums hover:underline focus-visible:underline"
    >
      <ClockIcon aria-hidden="true" className="size-3.5 shrink-0" />
      <span className="sr-only">{t("nav.history")}: </span>
      {t(runCount === 1 ? "history.one" : "history.many", runCount)}
      <ChevronRightIcon aria-hidden="true" className="size-3.5 shrink-0" />
    </Link>
  );
}

function ProjectCards({ projects, allowCreate = false }: { projects: Project[]; allowCreate?: boolean }) {
  const { t } = useLanguage();
  return (
    <div className="grid grid-cols-1 gap-3 @3xl:grid-cols-2">
      {projects.map((project) => {
        const scores = project.readiness?.metrics ?? project.scores;
        const total = scores?.length ? overallScore(scores) : null;
        return (
          <Card key={project.id} className={cn("project-tile h-full min-w-0", total === null ? "is-empty" : `is-${scoreTone(total)}`)}>
            <Link className="project-link" aria-label={projectTitle(project)} href={`/dashboard/projects/${project.id}`} />
            <CardHeader>
              <div className="min-w-0">
                <CardTitle className="flex items-center gap-1 font-sans">
                  <span className="min-w-0 wrap-anywhere">{projectTitle(project)}</span>
                  <ProjectActions project={project} />
                </CardTitle>
                <CardDescription className="flex flex-col items-start gap-1 wrap-anywhere">
                  <ProjectRunLink project={project} />
                  {project.description && <span>{project.description}</span>}
                </CardDescription>
              </div>
              <CardAction>
                {project.repo ? <NewTestRing project={project} score={total} /> : total !== null && <ScoreRing score={total} />}
              </CardAction>
            </CardHeader>
            <CardContent>
              {project.readiness && <p className="mb-2 text-xs text-muted-foreground">{t("summary.readiness")}</p>}
              {scores?.length ? (
                <ul className="project-stats">
                  {scores.map((item) => (
                    <li key={item.id} className={`is-${scoreTone(item.score)}`}>
                      <span className="project-stat-score">{item.score}</span>
                      <span className="project-stat-label">{t(`scores.${item.id}`)}</span>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="text-sm text-muted-foreground">{t("projects.noScores")}</p>
              )}
            </CardContent>
          </Card>
        );
      })}
      {allowCreate && (
        <Link className="project-link" href="/dashboard/projects/new">
          <Card className="project-tile project-create h-full items-center justify-center gap-1 px-4 text-center">
            <span className="project-create-icon" aria-hidden="true">
              <PlusIcon className="size-6" strokeWidth={1.6} />
            </span>
            <span className="text-base font-semibold">{t("projects.add")}</span>
            <CardDescription>{t("project.importTab")}</CardDescription>
          </Card>
        </Link>
      )}
    </div>
  );
}

function RunDetails({ entry, action }: { entry: HistoryEntry; action: ReturnType<typeof useReadiness> }) {
  const { readiness, tasks, testId } = entry;
  return (
    <>
      <RunTasks tasks={tasks} run={readiness} />
      {readiness?.performance && <PerformanceResults report={readiness.performance} />}
      {readiness && (
        <div className="space-y-2">
          <ReadinessInfo run={readiness} />
          {readiness.suite && <SuiteResults run={readiness} />}
          <ReadinessBreakdown run={readiness} />
        </div>
      )}
      {testId && <div className="border-t pt-4">{action(testId, entry.id, tasks)}</div>}
    </>
  );
}

function LatestRun({ entry }: { entry: DashboardRun }) {
  const { t } = useLanguage();
  const router = useRouter();
  const { readiness: run, tasks } = entry;
  const score = run.metrics.length ? overallScore(run.metrics) : null;
  // Change the query too: a hash-only navigation would skip the server refresh.
  const action = useReadiness(entry.projectId, (result) =>
    router.replace(`/dashboard?latest=${result.id}#run-${result.id}`));
  const details = useRef<HTMLDetailsElement>(null);
  const storageKey = `trace:expanded-run:${entry.id}`;

  // Remember only disclosure state in this tab, never the report itself.
  useEffect(() => {
    if (!details.current) return;
    if (window.location.hash === `#run-${entry.id}`) details.current.open = true;
    try {
      if (sessionStorage.getItem(storageKey)) details.current.open = true;
    } catch { /* Native disclosure still works with storage disabled. */ }
  }, [entry.id, storageKey]);

  return (
    <li id={`run-${entry.id}`} className="scroll-mt-4">
      <details className="group/test" ref={details} onToggle={(event) => {
        if (event.target !== event.currentTarget) return;
        try {
          if (event.currentTarget.open) sessionStorage.setItem(storageKey, "1");
          else sessionStorage.removeItem(storageKey);
        } catch { /* Storage is optional. */ }
      }}>
        <summary className="flex min-h-12 cursor-pointer list-none items-center gap-3 px-4 py-3 hover:bg-accent focus-visible:outline-2 focus-visible:-outline-offset-2 [&::-webkit-details-marker]:hidden">
          <ChevronRightIcon className="size-4 shrink-0 group-open/test:rotate-90" aria-hidden="true" />
          <span className="flex min-w-0 flex-1 flex-col gap-1">
            <span className="truncate font-medium">
              {entry.label} <span className="text-muted-foreground">· {entry.name ?? (tasks.length === 1
                ? <ResultMarkdown inline text={tasks[0].task} />
                : t(entry.testId ? "test.general" : "summary.readiness"))}</span>
            </span>
            <span className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
              <time dateTime={entry.createdAt}>{runTime(entry.createdAt)}</time>
              {run.branch && (
                <span className="inline-flex min-w-0 items-center gap-1">
                  <GitBranchIcon className="size-3.5 shrink-0" aria-hidden="true" />
                  <span className="truncate">{run.branch}</span>
                </span>
              )}
            </span>
          </span>
          <span className="flex shrink-0 flex-col items-end gap-1 font-medium tabular-nums">
            {run.suite && <SuiteStatus passed={run.suite.passed} />}
            {score !== null && (
              <span className={scoreClass(score)}>
                <span className="sr-only">{t("summary.readiness")}: </span>
                {score}<span className="text-xs text-muted-foreground">/100</span>
              </span>
            )}
          </span>
        </summary>
        <div className="px-4 pb-4 sm:pl-11">
          <RunDetails entry={entry} action={action} />
        </div>
      </details>
    </li>
  );
}

function LatestRuns({ history }: { history: NonNullable<WorkspaceProps["latestRuns"]> }) {
  const { t } = useLanguage();
  const { entries, page, hasMore } = history;
  return (
    <section aria-labelledby="runs-title" className="flex flex-col gap-4">
      <h2 id="runs-title" className="m-0! scroll-mt-4 text-lg">{t("run.latest")}</h2>
      {entries.length > 0 || page > 1 ? (
        <Card className="gap-0 py-0">
          <ol className="divide-y">
            {entries.map((entry) => <LatestRun key={entry.id} entry={entry} />)}
          </ol>
          {(hasMore || page > 1) && (
            <div className="flex justify-between border-t px-4 py-3 text-sm">
              {page > 1 && <Link href={`/dashboard?page=${page - 1}#runs-title`}>{t("history.newer")}</Link>}
              {hasMore && <Link className="ml-auto" href={`/dashboard?page=${page + 1}#runs-title`}>{t("history.older")}</Link>}
            </div>
          )}
        </Card>
      ) : (
        <p className="flex items-center gap-2 text-sm text-muted-foreground">
          <ClockIcon className="size-4" aria-hidden="true" />
          {t("projects.emptyDescription")}
        </p>
      )}
    </section>
  );
}

function ProjectSections({ projects, examples, latestRuns }: {
  projects: Project[];
  examples: Project[];
  latestRuns?: WorkspaceProps["latestRuns"];
}) {
  const { t } = useLanguage();

  return (
    <div className="@container flex flex-col gap-10">
      <section aria-labelledby="projects-title" className="flex flex-col gap-4">
        <h1 id="projects-title" className="m-0! text-lg">{t("nav.projects")}</h1>
        <ProjectCards projects={projects} allowCreate />
      </section>
      {latestRuns && <LatestRuns history={latestRuns} />}
      {examples.length > 0 && (
        <section aria-labelledby="examples-title" className="flex flex-col gap-4">
          <h2 id="examples-title" className="m-0! text-lg">{t("projects.examples")}</h2>
          <ProjectCards projects={examples} />
        </section>
      )}
      {latestRuns?.page === 1 && !latestRuns.entries.length && examples.length > 0 && (
        <section aria-labelledby="example-runs-title" className="flex flex-col gap-4">
          <h2 id="example-runs-title" className="m-0! text-lg">{t("run.examples")}</h2>
          <div className="grid grid-cols-1 gap-3 @3xl:grid-cols-2">
            <RunTrace projects={examples} />
            <OpenTasks projects={examples} />
          </div>
          <IndexChart projects={examples} />
        </section>
      )}
    </div>
  );
}

function Mark({ done }: { done: boolean }) {
  return done ? (
    <svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true">
      <path d="M3.5 8.2 6.4 11 12.5 5" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  ) : (
    <svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true">
      <path d="M4 8h8" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
    </svg>
  );
}

function IndexVisual({ item }: { item: Score }) {
  const { t } = useLanguage();
  if (item.id === "discoverability") {
    return (
      <div className="index-path">
        {item.marks.flatMap((mark, index) => {
          const node = (
            <article key={mark.id} className={`index-node is-${mark.tone}`}>
              <strong>{mark.label}</strong>
              <p>{mark.detail}</p>
            </article>
          );
          if (index === 0) return [node];
          return [<span key={`${mark.id}-line`} className="index-path-line" aria-hidden="true" />, node];
        })}
      </div>
    );
  }

  if (item.id === "understandability") {
    return (
      <div className="index-controls">
        {item.marks.map((mark) => (
          <article key={mark.id} className={`index-control is-${mark.tone}`}>
            <div className="index-control-face">{mark.tone === "good" ? mark.label : t("score.unnamed")}</div>
            <p>{mark.detail}</p>
          </article>
        ))}
      </div>
    );
  }

  if (item.id === "completion") {
    const done = item.marks.filter((mark) => mark.tone === "good").length;
    return (
      <div className="index-complete">
        <div className="index-meter" aria-hidden="true">
          {item.marks.map((mark) => (
            <span key={mark.id} className={`is-${mark.tone}`} />
          ))}
        </div>
        <p className="index-meter-note">
          {t("score.finished", done, item.marks.length)}
        </p>
        <ul className="index-complete-list">
          {item.marks.map((mark) => (
            <li key={mark.id} className={`is-${mark.tone}`}>
              <Mark done={mark.tone === "good"} />
              <span>
                <strong>{mark.label}</strong>
                {mark.detail}
              </span>
            </li>
          ))}
        </ul>
      </div>
    );
  }

  if (item.id === "efficiency") {
    return (
      <ol className="index-steps">
        {item.marks.map((mark, index) => (
          <li key={mark.id} className={`is-${mark.tone}`}>
            <span className="index-step-num">{index + 1}</span>
            <strong>{mark.label}</strong>
            <p>{mark.detail}</p>
          </li>
        ))}
      </ol>
    );
  }

  const inside = item.marks.filter((mark) => mark.tone === "good");
  const outside = item.marks.filter((mark) => mark.tone !== "good");
  return (
    <div className="index-bounds">
      <div className="index-bounds-in">
        <h3>{t("score.inside")}</h3>
        {inside.map((mark) => (
          <p key={mark.id}>
            <strong>{mark.label}</strong>
            {mark.detail}
          </p>
        ))}
      </div>
      <div className="index-bounds-out">
        <h3>{t("score.outside")}</h3>
        {outside.map((mark) => (
          <p key={mark.id}>
            <strong>{mark.label}</strong>
            {mark.detail}
          </p>
        ))}
      </div>
    </div>
  );
}

function ProjectDetail({ project, section }: { project: Project; section?: ProjectPage }) {
  const { t } = useLanguage();
  const router = useRouter();
  const projectPath = `/dashboard/projects/${encodeURIComponent(project.id)}`;
  const { readiness, history, runCount } = project;
  const performance = usePerformanceScore(project.performance);
  const scores = readiness?.metrics ?? project.scores;
  const total = scores?.length ? overallScore(scores) : null;
  const readinessAction = useReadiness(project.id, (run) =>
    router.replace(section === "analysis" ? router.asPath : runPath(project.id, run.id)));
  const [indexId, setIndexId] = useState(project.scores?.[0]?.id ?? "");
  const selectedIndex = project.scores?.find((item) => item.id === indexId) ?? project.scores?.[0];
  // Saved tests with Agent performance tasks, once each (a test appears per run in History).
  const agentTests: AgentTest[] = [];
  for (const entry of history?.entries ?? []) {
    const tasks = entry.tasks.filter((item) => item.kind === "performance").length;
    if (entry.testId && tasks && !agentTests.some((item) => item.testId === entry.testId)) {
      agentTests.push({ testId: entry.testId, tasks, label: entry.name ?? entry.tasks[0].task.slice(0, 60) });
    }
  }
  const breadcrumb = (
    <Breadcrumb
      items={[
        { icon: "home", label: t("nav.home"), href: "/dashboard" },
        { icon: "folder", label: t("nav.projects"), href: "/dashboard/projects" },
        { icon: "file", label: projectTitle(project), href: projectPath },
        ...(section ? [{ icon: section, label: t(section === "history" ? "nav.history" : `summary.${section}`) }] : []),
      ]}
    />
  );
  if (section === "history") {
    return (
      <>
        {breadcrumb}
        <div className="project-page-head flex-wrap items-center!">
          <div>
            <h1>{t("nav.history")}</h1>
            {runCount !== undefined && (
              <p className="mt-1 text-sm text-muted-foreground tabular-nums">
                {t(runCount === 1 ? "history.one" : "history.many", runCount)}
              </p>
            )}
          </div>
          {project.repo && readinessAction()}
        </div>
        {history && (history.entries.length > 0 || history.page > 1) ? (
          <RunHistory projectId={project.id} history={history} action={readinessAction} />
        ) : (
          <Empty className="border">
            <EmptyHeader>
              <ClockIcon className="size-5 text-muted-foreground" aria-hidden="true" />
              <EmptyDescription>{t("projects.emptyDescription")}</EmptyDescription>
            </EmptyHeader>
          </Empty>
        )}
      </>
    );
  }
  return (
    <>
      {breadcrumb}
      {!section && (
        <div className="project-page-head -my-2 items-center!">
          <div className="flex min-w-0 flex-col gap-1.5 wrap-anywhere">
            <div className="flex items-center gap-2">
              <h1 className="min-w-0">{projectTitle(project)}</h1>
              <ProjectActions project={project} />
            </div>
            {project.repo && (
              <div className="project-repo flex flex-wrap items-center gap-x-3 gap-y-1.5">
                <a
                  href={`https://github.com/${project.repo}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-muted-foreground hover:underline focus-visible:underline"
                >
                  {project.repo}
                </a>
                <SuiteSetup key={project.id} projectId={project.id} repo={project.repo} />
              </div>
            )}
            <p className="flex flex-col items-start gap-1.5 text-sm">
              {project.description && <span className="block">{project.description}</span>}
              <ProjectRunLink project={project} />
            </p>
          </div>
          {project.repo ? <NewTestRing project={project} score={total} large /> : total !== null && <ScoreRing score={total} large />}
        </div>
      )}
      {!section && project.repo && <AgentRuns key={project.id} projectId={project.id} tests={agentTests} />}
      <ProjectSummary
        projectPath={projectPath}
        section={section}
        scores={performance ? [performance] : project.scores}
        readiness={readiness}
        action={project.repo ? readinessAction() : null}
      >
        {project.run && project.scores?.length ? (
          <>
            <dl className="project-facts">
              <div>
                <dt>{t("project.surface")}</dt>
                <dd>{project.run.surface}</dd>
              </div>
              <div>
                <dt>{t("project.protocol")}</dt>
                <dd>{project.run.protocol}</dd>
              </div>
              <div>
                <dt>{t("project.model")}</dt>
                <dd>{project.run.model}</dd>
              </div>
              <div>
                <dt>{t("project.successRate")}</dt>
                <dd>{project.run.success}</dd>
              </div>
              <div>
                <dt>{t("project.tools")}</dt>
                <dd>{project.run.tools}</dd>
              </div>
            </dl>
            <Tabs className="mt-6" value={selectedIndex?.id} onValueChange={(value) => { if (typeof value === "string") setIndexId(value); }}>
              <TabsList variant="line" className="h-auto! w-full flex-wrap justify-start gap-x-5 bg-transparent p-0">
                {project.scores.map((item) => (
                  <TabsTrigger key={item.id} value={item.id} className={cn("h-auto! flex-col items-start gap-1 rounded-none px-0 pb-3 text-muted-foreground after:opacity-100 data-active:text-muted-foreground", scoreLine(item.score))}>
                    <span className={cn("text-base font-semibold", scoreClass(item.score))}>{item.score}</span>
                    <span className="text-[0.68rem] font-medium tracking-wide uppercase">{t(`scores.${item.id}`)}</span>
                  </TabsTrigger>
                ))}
              </TabsList>
              {selectedIndex ? (
                <TabsContent value={selectedIndex.id}>
                  <Card className="project-index">
                    <CardContent>
                      <div className="project-index-head">
                        <ScoreRing score={selectedIndex.score} large />
                        <div>
                          <h2>{t(`scores.${selectedIndex.id}`)}</h2>
                          <p className="project-index-question">{t(`questions.${selectedIndex.id}`)}</p>
                          <p className="project-index-detail">{selectedIndex.detail}</p>
                        </div>
                      </div>
                      <IndexVisual item={selectedIndex} />
                    </CardContent>
                  </Card>
                </TabsContent>
              ) : null}
            </Tabs>
          </>
        ) : null}
      </ProjectSummary>
      {!section && history && history.entries.length > 0 && (
        <RunHistory projectId={project.id} history={history} action={readinessAction} preview />
      )}
    </>
  );
}

function RunHistory({ projectId, history, action, preview = false }: {
  projectId: string;
  history: ProjectHistory;
  action: ReturnType<typeof useReadiness>;
  preview?: boolean;
}) {
  const { t } = useLanguage();
  const router = useRouter();
  const path = historyPath(projectId);
  const compact = preview && !router.query.run && !router.query.page;
  const entries = compact ? history.entries.slice(0, 3) : history.entries;
  return (
    <Card id="history" tabIndex={-1} aria-label={t("nav.history")} className="gap-0 py-0">
      {preview && (
        <Link href={path} className="group flex min-h-12 items-center gap-2 border-b px-4 focus-visible:outline-2 focus-visible:-outline-offset-2">
          <ClockIcon className="size-4" aria-hidden="true" />
          <h2 className="m-0! text-base group-hover:underline">{t("nav.history")}</h2>
          <ChevronRightIcon className="size-4" aria-hidden="true" />
        </Link>
      )}
      <ul className="divide-y px-4">
        {entries.map((test) => (
          <li key={test.id} id={`run-${test.id}`} className="scroll-mt-4" tabIndex={-1}>
            <details className="group/test" open={router.query.run === test.id}>
              <summary className="flex min-h-12 list-none items-center gap-3 py-3 focus-visible:outline-2 [&::-webkit-details-marker]:hidden">
                <ChevronRightIcon className="size-4 shrink-0 group-open/test:rotate-90" aria-hidden="true" />
                <span className="min-w-0 flex-1">
                  <span className="block truncate font-medium">
                    {test.readiness?.suite ? `trace.json · ${test.readiness.branch}` : test.name ?? (test.tasks.length === 1
                      ? <ResultMarkdown inline text={test.tasks[0].task} />
                      : t(test.testId ? "test.general" : "summary.readiness"))}
                  </span>
                  <span className="text-xs text-muted-foreground">
                    <time dateTime={test.createdAt}>{runTime(test.createdAt)}</time>
                    {test.readiness?.suite && ` · ${test.readiness.suite.source === "github" ? "GitHub Actions" : "TRACE"}`}
                    {test.tasks.length === 1 && ` · ${t(`test.${test.tasks[0].kind}`)}`}
                    {test.tasks.length > 1 && ` · ${t("test.taskCount", test.tasks.length)}`}
                  </span>
                </span>
                <span className="flex shrink-0 flex-col items-end gap-1 text-sm font-medium tabular-nums">
                  {test.readiness?.suite && <SuiteStatus passed={test.readiness.suite.passed} />}
                  {test.readiness ? (
                    <span className={test.readiness.suite ? "text-xs text-muted-foreground" : undefined}>
                      <span className="sr-only">{t("summary.readiness")}: </span>
                      {overallScore(test.readiness.metrics)}/100
                    </span>
                  ) : t("test.notRun")}
                </span>
              </summary>
              <div className="pb-4 sm:pl-7">
                <RunDetails entry={test} action={action} />
              </div>
            </details>
          </li>
        ))}
      </ul>
      {!compact && (history.page > 1 || history.hasMore) && (
        <div className="flex justify-between border-t px-4 py-3 text-sm">
          {history.page > 1 && <Link href={`${path}?page=${history.page - 1}`}>{t("history.newer")}</Link>}
          {history.hasMore && <Link className="ml-auto" href={`${path}?page=${history.page + 1}`}>{t("history.older")}</Link>}
        </div>
      )}
    </Card>
  );
}

type CrumbIconName = keyof typeof crumbIcons;

const crumbIcons = {
  home: HomeIcon,
  folder: FolderIcon,
  file: FileIcon,
  issues: CircleDotIcon,
  analysis: ChartNoAxesColumnIcon,
  history: ClockIcon,
  settings: SettingsIcon,
  preferences: SlidersHorizontalIcon,
  connections: LinkIcon,
  clock: ClockIcon,
} as const;

const SearchSlot = createContext<ReactNode>(null);
const MobileNavContext = createContext<(() => void) | null>(null);

function DesktopSidebar({ children }: { children: (compact: boolean, folded: boolean) => ReactNode }) {
  const { open, toggleSidebar } = useSidebar();
  const { t } = useLanguage();
  const label = t(open ? "aria.collapseSidebar" : "aria.expandSidebar");
  const track = useRef<HTMLDivElement>(null);
  const [phase, setPhase] = useState<"fold" | "slide" | null>(null);
  const expanded = open || phase === "fold";
  const compact = !open && !phase;
  const folded = phase === "slide" || !open;

  // Follow the actual transition, including a shortened reversal or no open groups.
  useEffect(() => {
    if (!phase || !track.current) return;
    const targets = phase === "fold"
      ? Array.from(track.current.querySelectorAll('[data-sidebar="group-content"]'))
      : [track.current];
    const transitions = targets.flatMap((target) => target.getAnimations().map((animation) => animation.finished));
    let cancelled = false;
    Promise.allSettled(transitions).then(() => {
      if (cancelled) return;
      if (phase === "fold" && !open) setPhase("slide");
      else if (phase === "slide" && open) setPhase("fold");
      else setPhase(null);
    });
    return () => { cancelled = true; };
  }, [open, phase]);

  return (
    <Sidebar
      id="workspace-sidebar"
      collapsible="none"
      data-state={expanded ? "expanded" : "collapsed"}
      data-phase={phase ?? undefined}
      data-folded={folded || undefined}
      data-compact={compact || undefined}
      className="sticky top-0 z-20 shrink-0 self-start max-md:hidden"
    >
      <div className="sidebar-track" ref={track}>
        <div className="sidebar-clip">
          <div className="sidebar-view">{children(compact, folded)}</div>
        </div>
        <Tooltip>
          <TooltipTrigger
            render={<Button variant="outline" size="icon-sm" className="sidebar-toggle" />}
            aria-label={label}
            aria-controls="workspace-sidebar"
            aria-expanded={open}
            onClick={(event) => {
              const animate = event.detail > 0 && !window.matchMedia("(prefers-reduced-motion: reduce)").matches;
              if (open && !phase) {
                track.current?.querySelector('[data-slot="scroll-area-viewport"]')?.scrollTo(0, 0);
              }
              // Keep the current phase on a second click so CSS reverses in place.
              const firstPhase = open ? "fold" : "slide";
              setPhase(animate ? phase ?? firstPhase : null);
              toggleSidebar();
            }}
          >
            <ChevronRightIcon aria-hidden="true" />
          </TooltipTrigger>
          <TooltipContent side="right" sideOffset={8}>{label}</TooltipContent>
        </Tooltip>
      </div>
    </Sidebar>
  );
}

function MobileNavButton() {
  const open = useContext(MobileNavContext);
  const { t } = useLanguage();
  if (!open) return null;
  return (
    <Button type="button" variant="ghost" size="icon-sm" className="-ml-1 shrink-0 md:hidden" aria-label={t("aria.openNavigation")} onClick={open}>
      <PanelLeftIcon />
    </Button>
  );
}

function Breadcrumb({ items }: { items: { label: string; href?: string; icon: CrumbIconName }[] }) {
  const search = useContext(SearchSlot);
  return (
    <div className="flex min-w-0 flex-col gap-3 md:flex-row md:items-center md:justify-between md:gap-4">
    <div className="flex min-w-0 items-center gap-2">
    <MobileNavButton />
    <Crumbs className="min-w-0">
      <BreadcrumbList>
        {items.map((item, index) => {
          const current = index === items.length - 1;
          const Icon = crumbIcons[item.icon];
          const iconOnly = item.icon === "home" && items.length > 1;
          const body = (
            <>
              <Icon />
              {iconOnly ? <span className="sr-only">{item.label}</span> : item.icon === "file" ? (
                <span className="max-w-[40vw] truncate md:max-w-[24vw]" title={item.label}>{item.label}</span>
              ) : item.label}
            </>
          );
          return (
            <Fragment key={`${item.icon}-${item.label}`}>
              {index > 0 ? <BreadcrumbSeparator /> : null}
              <BreadcrumbItem>
                {item.href && !current ? (
                  <BreadcrumbLink render={<Link href={item.href} />} className="inline-flex items-center gap-2 [&_svg]:size-4">
                    {body}
                  </BreadcrumbLink>
                ) : (
                  <BreadcrumbPage className="inline-flex items-center gap-2 [&_svg]:size-4">{body}</BreadcrumbPage>
                )}
              </BreadcrumbItem>
            </Fragment>
          );
        })}
      </BreadcrumbList>
    </Crumbs>
    </div>
    {search ? <div className="w-64 max-w-full min-w-0 shrink">{search}</div> : null}
    </div>
  );
}

type TextSize = "small" | "medium" | "large";
type ThemeChoice = "light" | "dark" | "system";

// The theme bootstrap sets these attributes before hydration. Read them
// directly after SSR and follow subsequent changes without duplicating state.
function subscribePreferences(notify: () => void) {
  const observer = new MutationObserver(notify);
  observer.observe(document.documentElement, { attributeFilter: ["data-text-size", "data-theme"] });
  return () => observer.disconnect();
}

function Preferences() {
  const { language, setLanguage, t } = useLanguage();
  const textSize = useSyncExternalStore(subscribePreferences, () => document.documentElement.dataset.textSize ?? "medium", () => "medium");
  const theme = useSyncExternalStore(subscribePreferences, () => document.documentElement.dataset.theme ?? "system", () => "system");
  const [languageMenuOpen, setLanguageMenuOpen] = useState(false);

  function chooseLanguage(next: typeof language) {
    setLanguage(next);
    setLanguageMenuOpen(false);
  }

  function chooseSize(next: TextSize) {
    if (next === "medium") {
      localStorage.removeItem("text-size");
      delete document.documentElement.dataset.textSize;
      return;
    }
    localStorage.setItem("text-size", next);
    document.documentElement.dataset.textSize = next;
  }

  function chooseTheme(next: ThemeChoice) {
    const dark = next === "dark" || (next === "system" && window.matchMedia("(prefers-color-scheme: dark)").matches);
    document.documentElement.classList.toggle("dark", dark);
    if (next === "system") {
      localStorage.removeItem("theme");
      delete document.documentElement.dataset.theme;
      return;
    }
    localStorage.setItem("theme", next);
    document.documentElement.dataset.theme = next;
  }

  return (
    <FieldGroup>
      <Field orientation="horizontal" className="flex-wrap items-center justify-between gap-x-4 gap-y-3 border-b py-4">
        <FieldLabel>{t("preferences.textSize")}</FieldLabel>
        <ToggleGroup spacing={0} variant="outline" size="sm" value={[textSize]} onValueChange={(next) => { const value = next[0]; if (value === "small" || value === "medium" || value === "large") chooseSize(value); }} aria-label={t("preferences.textSize")}>
          <ToggleGroupItem value="small">{t("sizes.small")}</ToggleGroupItem>
          <ToggleGroupItem value="medium">{t("sizes.medium")}</ToggleGroupItem>
          <ToggleGroupItem value="large">{t("sizes.large")}</ToggleGroupItem>
        </ToggleGroup>
      </Field>
      <Field orientation="horizontal" className="flex-wrap items-center justify-between gap-x-4 gap-y-3 border-b py-4">
        <FieldLabel>{t("preferences.theme")}</FieldLabel>
        <ToggleGroup spacing={0} variant="outline" size="sm" value={[theme]} onValueChange={(next) => { const value = next[0]; if (value === "light" || value === "dark" || value === "system") chooseTheme(value); }} aria-label={t("preferences.theme")}>
          <ToggleGroupItem value="light">{t("themes.light")}</ToggleGroupItem>
          <ToggleGroupItem value="dark">{t("themes.dark")}</ToggleGroupItem>
          <ToggleGroupItem value="system">{t("themes.system")}</ToggleGroupItem>
        </ToggleGroup>
      </Field>
      <Field orientation="horizontal" className="flex-wrap items-center justify-between gap-x-4 gap-y-3 border-b py-4">
        <FieldLabel>{t("preferences.language")}</FieldLabel>
        <DropdownMenu open={languageMenuOpen} onOpenChange={setLanguageMenuOpen}>
          <DropdownMenuTrigger render={<Button variant="outline" size="sm" className="w-36 max-w-full justify-between overflow-hidden" />}>
            <span className="truncate">{languageOptions.find((option) => option.value === language)?.label}</span>
            <ChevronDownIcon />
          </DropdownMenuTrigger>
          <DropdownMenuContent className="w-36">
            <DropdownMenuRadioGroup value={language} onValueChange={(value) => { const option = languageOptions.find((item) => item.value === value); if (option) chooseLanguage(option.value); }}>
              {languageOptions.map((option) => (
                <DropdownMenuRadioItem key={option.value} value={option.value}>{option.label}</DropdownMenuRadioItem>
              ))}
            </DropdownMenuRadioGroup>
          </DropdownMenuContent>
        </DropdownMenu>
      </Field>
    </FieldGroup>
  );
}

type GithubRepo = {
  id: number;
  name: string;
  fullName: string;
  description: string;
  private: boolean;
};

function ProjectForm() {
  const { t } = useLanguage();
  const router = useRouter();
  const [repos, setRepos] = useState<GithubRepo[]>([]);
  const [search, setSearch] = useState("");
  const repoList = useRef<HTMLDivElement>(null);
  const [connected, setConnected] = useState(true);
  const [failed, setFailed] = useState(false);
  const [selected, setSelected] = useState<number | null>(null);
  const [saving, setSaving] = useState(false);
  const [nextPage, setNextPage] = useState<number | null>(1);
  const [loadMore, setLoadMore] = useState(true);
  const query = search.trim().toLowerCase();
  const matches = query ? repos.filter((repo) => repo.fullName.toLowerCase().includes(query)) : repos;
  const canImport = !saving && matches.some((repo) => repo.id === selected);
  // A search continues through the connected account's remaining pages, once per page.
  const page = !failed && (loadMore || query) ? nextPage : null;

  useEffect(() => {
    if (page === null) return;
    const controller = new AbortController();
    fetch(`/api/github/repos?page=${page}`, { signal: controller.signal })
      .then((response) => {
        if (response.status === 401) window.location.replace("/sign-in");
        if (!response.ok) throw new Error("repos");
        return response.json() as Promise<{ connected: boolean; repos: GithubRepo[]; hasMore?: boolean }>;
      })
      .then((data) => {
        if (controller.signal.aborted) return;
        setConnected(data.connected);
        setNextPage(data.hasMore ? page + 1 : null);
        setLoadMore(false);
        setRepos((list) => {
          const byId = new Map(list.map((repo) => [repo.id, repo]));
          for (const repo of data.repos) byId.set(repo.id, repo);
          return [...byId.values()];
        });
      })
      .catch(() => {
        if (!controller.signal.aborted) setFailed(true);
      });
    return () => controller.abort();
  }, [page]);

  async function importProject() {
    if (!canImport) return;
    setSaving(true);
    setFailed(false);
    try {
      const response = await fetch("/api/github/repos", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: selected }),
      });
      if (response.status === 401) window.location.replace("/sign-in");
      if (!response.ok) throw new Error("import");
      const result = await response.json();
      if (result.id) {
        await router.replace(`/dashboard/projects/${result.id}`);
        return;
      }
      setConnected(false);
    } catch {
      setFailed(true);
    }
    setSaving(false);
  }

  return (
    <>
      <Breadcrumb
        items={[
          { icon: "home", label: t("nav.home"), href: "/dashboard" },
          { icon: "folder", label: t("nav.projects"), href: "/dashboard/projects" },
          { icon: "file", label: t("project.new") },
        ]}
      />
      <div className="flex min-h-[calc(100dvh-9.5rem)] items-center justify-center">
        <div className="w-full max-w-md">
          <h1 className="text-[1.75rem] leading-tight">{t("project.createTitle")}</h1>
          <p className="mt-2 text-balance text-muted-foreground">{t("project.createSubtitle")}</p>
          <Tabs defaultValue="github" className="mt-7">
            <TabsList variant="line">
              <TabsTrigger value="github">{t("project.importTab")}</TabsTrigger>
            </TabsList>
            <TabsContent value="github">
              {!connected ? (
                <div className="mt-5">
                  <p className="text-sm text-muted-foreground">{t("project.importDisconnected")}</p>
                  <Button className="mt-4 h-11 w-full" nativeButton={false} render={<Link href="/settings/connections?from=import" />}>
                    {t("connections.connect")}
                  </Button>
                </div>
              ) : (
              <form className="mt-5" onSubmit={(event) => { event.preventDefault(); void importProject(); }}>
                <div className="relative mb-3">
                  <SearchIcon aria-hidden="true" className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
                  <Input
                    type="search"
                    aria-label={t("project.searchRepos")}
                    placeholder={t("project.searchRepos")}
                    autoComplete="off"
                    autoCapitalize="none"
                    spellCheck={false}
                    className="h-9 pl-9"
                    value={search}
                    disabled={saving}
                    onChange={(event) => {
                      setSearch(event.target.value);
                      repoList.current?.scrollTo(0, 0);
                    }}
                    onKeyDown={(event) => {
                      if (event.key === "Enter") event.preventDefault();
                    }}
                  />
                </div>
                {failed ? <p role="alert" className="text-sm">{t("project.importError")}</p> : null}
                <div ref={repoList} className="flex h-[min(18rem,40dvh)] flex-col gap-1 overflow-auto overscroll-contain" role="radiogroup" aria-label={t("project.importTab")}>
                  {matches.map((item) => (
                    <label
                      key={item.id}
                      className="flex cursor-pointer items-start gap-3 rounded-[var(--radius)] px-3 py-2 hover:bg-accent/60 has-checked:bg-accent"
                    >
                      <input type="radio" name="repo" className="mt-1 accent-foreground" checked={selected === item.id} onChange={() => setSelected(item.id)} />
                      <span className="flex min-w-0 flex-col gap-0.5 wrap-anywhere">
                        <span className="font-medium">{item.fullName}</span>
                        {item.description ? <span className="text-sm text-muted-foreground">{item.description}</span> : null}
                        {item.private ? <span className="text-sm text-muted-foreground">{t("project.private")}</span> : null}
                      </span>
                    </label>
                  ))}
                  {page !== null && <p role="status" className="p-3 text-sm text-muted-foreground">{t("project.importLoading")}</p>}
                  {!failed && nextPage === null && !matches.length && (
                    <p role="status" className="p-3 text-sm text-muted-foreground">{t(repos.length ? "search.noResults" : "project.importEmpty")}</p>
                  )}
                  {nextPage !== null && page === null ? (
                    <Button type="button" variant="ghost" onClick={() => { setFailed(false); setLoadMore(true); }}>
                      {t("project.more")}
                    </Button>
                  ) : null}
                </div>
                <Button type="submit" className="mt-4 h-11 w-full" disabled={!canImport}>{t("project.importAction")}</Button>
              </form>
              )}
            </TabsContent>
          </Tabs>
          <p className="mt-4 text-center text-sm text-muted-foreground">
            <Link className="font-semibold text-foreground no-underline" href="/dashboard/projects">{t("project.back")}</Link>
          </p>
        </div>
      </div>
    </>
  );
}

export default function DashboardShell({
  view = "home",
  projectId = "",
  projectSection,
  imports,
  removedExampleIds,
  exampleEdits,
  recentRuns,
  latestRuns,
  userName,
  sidebarOpen,
  github,
}: WorkspaceProps & {
  view?: "home" | "projects" | "project" | "settings" | "preferences" | "connections";
  projectId?: string;
  projectSection?: ProjectPage;
}) {
  const examples = startingProjects
    .filter((project) => !removedExampleIds.includes(project.id))
    .map((project) => ({ ...project, ...exampleEdits.find((edit) => edit.id === project.id) }));
  const projects: Project[] = [...imports, ...examples];
  const [logoutFailed, setLogoutFailed] = useState(false);
  const [projectsOpen, setProjectsOpen] = useState(true);
  const [historyOpen, setHistoryOpen] = useState(true);
  const [navOpen, setNavOpen] = useState(false);
  const router = useRouter();
  const { t } = useLanguage();
  const history = recentRuns.map((run) => ({
    id: run.id,
    href: runPath(run.projectId, run.id),
    label: [run.name, run.label, runTime(run.createdAt)].filter(Boolean).join(" · "),
  }));
  const selectedHistory = history.find((item) => item.id === router.query.run);

  async function signOut() {
    setLogoutFailed(false);
    const result = await authClient.signOut().catch(() => null);
    if (!result || result.error) {
      setLogoutFailed(true);
      return;
    }
    window.location.replace("/");
  }

  useEffect(() => {
    const query = window.matchMedia("(min-width: 768px)");
    const close = () => {
      if (query.matches) setNavOpen(false);
    };
    query.addEventListener("change", close);
    return () => query.removeEventListener("change", close);
  }, []);

  function addProject() {
    setNavOpen(false);
    setProjectsOpen(true);
    router.push("/dashboard/projects/new");
  }

  let main: ReactNode;
  if (view === "settings" || view === "preferences" || view === "connections") {
    main = (
      <>
        <Breadcrumb
          items={
            view === "settings"
              ? [
                  { icon: "home", label: t("nav.home"), href: "/dashboard" },
                  { icon: "settings", label: t("nav.settings") },
                ]
              : [
                  { icon: "home", label: t("nav.home"), href: "/dashboard" },
                  { icon: "settings", label: t("nav.settings"), href: "/settings" },
                  { icon: view, label: t(`${view}.title`) },
                ]
          }
        />
        {view === "settings" ? (
          <div className="flex flex-col">
            {[
              { href: "/settings/preferences", label: t("preferences.title"), note: t("preferences.note") },
              { href: "/settings/connections", label: t("connections.title"), note: t("connections.note") },
            ].map((page) => (
              <div key={page.href}>
                <Button variant="ghost" nativeButton={false} render={<Link href={page.href} />} className="h-auto w-full justify-between px-1 py-3 text-left whitespace-normal">
                  <span className="flex min-w-0 flex-col items-start gap-0.5">
                    <span className="font-semibold">{page.label}</span>
                    <span className="text-sm font-normal text-muted-foreground">{page.note}</span>
                  </span>
                  <ChevronRightIcon data-icon="inline-end" />
                </Button>
                <Separator />
              </div>
            ))}
          </div>
        ) : view === "connections" ? (
          <Connections github={github} />
        ) : (
          <Preferences />
        )}
      </>
    );
  } else if (view === "projects") {
    main = (
      <>
        <Breadcrumb
          items={[
            { icon: "home", label: t("nav.home"), href: "/dashboard" },
            { icon: "folder", label: t("nav.projects") },
          ]}
        />
        <ProjectSections projects={imports} examples={examples} />
      </>
    );
  } else if (view === "project") {
    const project = projects.find((item) => item.id === projectId);
    main = projectId === "new" && !projectSection ? (
      <ProjectForm />
    ) : project ? (
      <ProjectDetail key={project.id} project={project} section={projectSection} />
    ) : (
      <>
        <Breadcrumb
          items={[
            { icon: "home", label: t("nav.home"), href: "/dashboard" },
            { icon: "folder", label: t("nav.projects"), href: "/dashboard/projects" },
          ]}
        />
        <Empty className="border">
          <EmptyHeader>
            <EmptyDescription>{t("project.empty")}</EmptyDescription>
          </EmptyHeader>
        </Empty>
      </>
    );
  } else {
    main = (
      <>
        <Breadcrumb items={[{ icon: "home", label: t("nav.home") }]} />
        <ProjectSections projects={imports} examples={examples} latestRuns={latestRuns} />
      </>
    );
  }

  function navigation(compact = false, folded = false) {
    const showingHistory = projectSection === "history" || Boolean(selectedHistory);
    const showProjects = projectsOpen && !compact;
    const showHistory = historyOpen && !compact;
    const projectRows = showProjects ? projects.length : 0;

    return (
      <>
          <SidebarHeader>
            <SidebarMenu>
              <SidebarMenuItem>
                <DropdownMenu>
                  <DropdownMenuTrigger
                    aria-label={compact ? userName : undefined}
                    render={<SidebarMenuButton className="sidebar-row sidebar-account" size="lg" tooltip={compact ? userName : undefined} />}
                  >
                    <Avatar>
                      <AvatarFallback className="bg-primary text-primary-foreground">{userName.slice(0, 2).toUpperCase()}</AvatarFallback>
                    </Avatar>
                    {!compact && (
                      <>
                        <span className="truncate font-medium">{userName}</span>
                        <ChevronRightIcon className="ml-auto" />
                      </>
                    )}
                  </DropdownMenuTrigger>
                  <DropdownMenuContent className="w-48!" align="start" side={compact ? "right" : "bottom"} sideOffset={compact ? 12 : 6}>
                    <DropdownMenuGroup>
                      <DropdownMenuItem render={<Link href="/settings" />} nativeButton={false}>
                        <SettingsIcon data-icon="inline-start" />
                        {t("user.settings")}
                      </DropdownMenuItem>
                      <DropdownMenuItem onClick={signOut}>
                        <LogOutIcon data-icon="inline-start" />
                        {t("user.logout")}
                      </DropdownMenuItem>
                    </DropdownMenuGroup>
                  </DropdownMenuContent>
                </DropdownMenu>
                {logoutFailed ? <p role="alert" className="px-2 text-sm">{t("auth.logoutFailed")}</p> : null}
              </SidebarMenuItem>
            </SidebarMenu>
          </SidebarHeader>
          <SidebarContent style={{ "--project-rows": projectRows } as CSSProperties}>
            <ScrollArea className="h-full">
              <SidebarGroup>
                <SidebarMenu>
                  <SidebarMenuItem>
                    <SidebarMenuButton
                      className="sidebar-row"
                      render={<Link href="/dashboard" />}
                      aria-label={t("nav.home")}
                      tooltip={compact ? t("nav.home") : undefined}
                      isActive={view === "home" && !showingHistory}
                    >
                      <HomeIcon />
                      {!compact && <span>{t("nav.home")}</span>}
                    </SidebarMenuButton>
                  </SidebarMenuItem>
                </SidebarMenu>
              </SidebarGroup>
              <Collapsible open={showProjects} onOpenChange={setProjectsOpen}>
                <SidebarGroup>
                  <div className="flex items-center gap-1">
                    <SidebarMenu className="flex-1">
                      <SidebarMenuItem>
                        <SidebarMenuButton
                          className="sidebar-row"
                          render={<Link href="/dashboard/projects" />}
                          aria-label={t("nav.projects")}
                          tooltip={compact ? t("nav.projects") : undefined}
                          isActive={view === "projects" || (view === "project" && (!showProjects || projectId === "new") && !showingHistory)}
                        >
                          <FolderIcon />
                          {!compact && <span>{t("nav.projects")}</span>}
                        </SidebarMenuButton>
                      </SidebarMenuItem>
                    </SidebarMenu>
                    {!compact && (
                      <div className="flex items-center gap-1" inert={folded}>
                        <CollapsibleTrigger className="inline-flex size-7 items-center justify-center rounded-md hover:bg-sidebar-accent" aria-label={projectsOpen ? t("aria.collapseProjects") : t("aria.expandProjects")}>
                          <ChevronRightIcon className={cn("size-4 motion-safe:transition-transform", projectsOpen && !folded && "rotate-90")} />
                        </CollapsibleTrigger>
                        <Button variant="ghost" size="icon-sm" aria-label={t("aria.addProject")} onClick={addProject}>
                          <PlusIcon />
                        </Button>
                      </div>
                    )}
                  </div>
                  <CollapsibleContent inert={folded} className="pl-5">
                    <SidebarGroupContent>
                      <SidebarMenu>
                        {projects.map((project) => (
                          <SidebarMenuItem key={project.id}>
                            <SidebarMenuButton render={<Link href={`/dashboard/projects/${project.id}`} />} isActive={view === "project" && projectId === project.id}>
                              <FolderIcon />
                              <span>{projectTitle(project)}</span>
                            </SidebarMenuButton>
                          </SidebarMenuItem>
                        ))}
                      </SidebarMenu>
                    </SidebarGroupContent>
                  </CollapsibleContent>
                </SidebarGroup>
              </Collapsible>
              {history.length > 0 && <Collapsible className="sidebar-history" open={showHistory} onOpenChange={setHistoryOpen}>
                <SidebarGroup>
                  {compact ? (
                    <DropdownMenu>
                      <DropdownMenuTrigger
                        aria-label={t("nav.history")}
                        render={<SidebarMenuButton className="sidebar-row" tooltip={t("nav.history")} isActive={showingHistory} />}
                      >
                        <ClockIcon />
                      </DropdownMenuTrigger>
                      <DropdownMenuContent side="right" sideOffset={12} className="w-52!">
                        <DropdownMenuGroup>
                          {history.map((item) => (
                            <DropdownMenuItem
                              key={item.id}
                              render={<Link href={item.href} />}
                              nativeButton={false}
                            >
                              <ClockIcon />
                              {item.label}
                            </DropdownMenuItem>
                          ))}
                        </DropdownMenuGroup>
                      </DropdownMenuContent>
                    </DropdownMenu>
                  ) : (
                    <CollapsibleTrigger
                      render={<SidebarMenuButton className="sidebar-row" isActive={showingHistory && (!showHistory || !selectedHistory)} />}
                      aria-label={historyOpen ? t("aria.collapseHistory") : t("aria.expandHistory")}
                      inert={folded}
                    >
                      <ClockIcon />
                      <span className="truncate">{t("nav.history")}</span>
                      <ChevronRightIcon className={cn("ml-auto motion-safe:transition-transform", historyOpen && !folded && "rotate-90")} />
                    </CollapsibleTrigger>
                  )}
                  <CollapsibleContent inert={folded} className="pl-5">
                    <SidebarGroupContent>
                      <SidebarMenu>
                        {history.map((item) => (
                          <SidebarMenuItem key={item.id}>
                            <SidebarMenuButton
                              render={<Link href={item.href} />}
                              isActive={selectedHistory?.id === item.id}
                            >
                              <ClockIcon />
                              <span>{item.label}</span>
                            </SidebarMenuButton>
                          </SidebarMenuItem>
                        ))}
                      </SidebarMenu>
                    </SidebarGroupContent>
                  </CollapsibleContent>
                </SidebarGroup>
              </Collapsible>}
            </ScrollArea>
          </SidebarContent>
      </>
    );
  }

  return (
    <MobileNavContext.Provider value={() => setNavOpen(true)}>
    <SearchSlot.Provider value={<CommandPalette projects={projects} history={history} />}>
    <TooltipProvider>
      <SidebarProvider defaultOpen={sidebarOpen} className="bg-background md:flex-row flex-col" style={{ "--sidebar-width": "15.5rem" } as CSSProperties}>
        <DesktopSidebar>{navigation}</DesktopSidebar>
        <Sheet open={navOpen} onOpenChange={setNavOpen}>
          <SheetContent
            side="left"
            className="h-dvh max-h-dvh w-[min(18rem,calc(100%-2.5rem))] gap-0 overflow-hidden bg-sidebar p-0 text-sidebar-foreground data-[side=left]:w-[min(18rem,calc(100%-2.5rem))] [&>[data-slot=sheet-close]]:top-[max(0.75rem,env(safe-area-inset-top,0px))]"
            onClick={(event) => {
              if ((event.target as HTMLElement).closest("a")) setNavOpen(false);
            }}
          >
            <SheetHeader className="sr-only">
              <SheetTitle>{t("aria.openNavigation")}</SheetTitle>
              <SheetDescription>{t("aria.openNavigation")}</SheetDescription>
            </SheetHeader>
            <div className="flex h-full min-h-0 flex-col overflow-y-auto overscroll-contain pt-[env(safe-area-inset-top,0px)] pb-[env(safe-area-inset-bottom,0px)] [&_[data-slot=sidebar-header]]:pr-12">
              {navigation()}
            </div>
          </SheetContent>
        </Sheet>
        <SidebarInset className="min-w-0 bg-background max-md:overflow-x-clip">
          <div className="flex flex-col gap-6 px-4 pt-[max(1.25rem,env(safe-area-inset-top,0px))] pb-[max(1.25rem,env(safe-area-inset-bottom,0px))] md:px-9 md:py-7">{main}</div>
        </SidebarInset>
      </SidebarProvider>
      {(view === "home" || view === "projects") && <ProjectDeletedToast key={projects.length} />}
    </TooltipProvider>
    </SearchSlot.Provider>
    </MobileNavContext.Provider>
  );
}
