import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/router";
import { PlusIcon, SparklesIcon, XIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import TestRingButton from "@/components/TestRingButton";
import { ResultMarkdown } from "@/components/ResultMarkdown";
import { Input } from "@/components/ui/input";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Textarea } from "@/components/ui/textarea";
import { runError, runPath } from "@/components/Readiness";
import { McpSetup } from "@/components/McpPerformance";
import type { McpSelection } from "@/lib/performance";
import { useLanguage } from "@/lib/language";
import { maxTaskLength, maxTasksPerTab, testKinds, type TestKind } from "@/lib/test-tasks";

type Draft = { id: number; task: string };

function useSuggestions(projectId: string, kind: TestKind) {
  const { language } = useLanguage();
  const router = useRouter();
  const request = useRef<AbortController | null>(null);
  const [suggestions, setSuggestions] = useState<string[]>([]);
  const [loading, setLoading] = useState(false);
  const [notice, setNotice] = useState("");
  useEffect(() => () => request.current?.abort(), []);

  function reset() {
    request.current?.abort();
    request.current = null;
    setLoading(false);
    setSuggestions([]);
    setNotice("");
  }

  async function suggest(prefill?: (tasks: string[]) => void) {
    if (request.current) return;
    const controller = new AbortController();
    request.current = controller;
    setLoading(true);
    setNotice("");
    try {
      const response = await fetch(`/api/projects/${encodeURIComponent(projectId)}/suggestions`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ kind, language }),
        signal: controller.signal,
      });
      if (controller.signal.aborted) return;
      if (response.status === 401) {
        void router.replace("/sign-in");
        return;
      }
      if (!response.ok) {
        const errors: Record<number, string> = { 409: "githubAccess", 429: "limited", 503: "unconfigured" };
        setNotice(errors[response.status] ?? "suggestError");
        return;
      }
      const { tasks }: { tasks: string[] } = await response.json();
      if (controller.signal.aborted) return;
      if (prefill && tasks.length) {
        prefill(tasks);
      } else {
        setSuggestions(tasks);
        if (!tasks.length) setNotice("noSuggestions");
      }
    } catch {
      if (!controller.signal.aborted) setNotice("suggestError");
    } finally {
      if (request.current === controller) {
        request.current = null;
        setLoading(false);
      }
    }
  }
  return { suggestions, setSuggestions, loading, notice, reset, suggest };
}

function TaskEditor({ kind, drafts, update, pending, proposals }: {
  kind: TestKind;
  drafts: Draft[];
  update: (drafts: Draft[]) => void;
  pending: boolean;
  proposals: ReturnType<typeof useSuggestions>;
}) {
  const { t } = useLanguage();
  const focusDraft = useRef<number | null>(null);
  const { suggestions, setSuggestions, loading, notice, suggest } = proposals;
  const full = drafts.length >= maxTasksPerTab && drafts.every(({ task }) => task.trim());

  function add(task: string) {
    const empty = drafts.find((draft) => !draft.task.trim());
    const draft = { id: empty?.id ?? Math.max(...drafts.map((item) => item.id)) + 1, task };
    focusDraft.current = draft.id;
    if (task) setSuggestions((current) => current.filter((suggestion) => suggestion !== task));
    update(empty ? drafts.map((item) => item === empty ? draft : item) : [...drafts, draft]);
  }

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="font-medium">{t(kind === "performance" ? "test.task" : "test.check")}</span>
        <Button type="button" variant="outline" size="sm" onClick={() => void suggest()} disabled={pending || loading || full}>
          <SparklesIcon aria-hidden="true" />
          {t(loading ? "test.suggesting" : "test.suggest")}
        </Button>
      </div>
      <p className="text-xs leading-relaxed text-muted-foreground">{t("test.disclosure")}</p>
      <div aria-live="polite" className="empty:hidden">
        {notice && <p className="text-sm">{t(`test.${notice}`)}</p>}
        {suggestions.filter((task) => !drafts.some((draft) => draft.task.trim() === task)).map((task) => (
          <button
            key={task}
            type="button"
            className="flex w-full items-start gap-2 rounded-md px-2 py-2 text-left text-sm hover:bg-accent focus-visible:outline-2 disabled:opacity-50"
            disabled={pending || full}
            onClick={() => add(task)}
          >
            <PlusIcon className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
            <ResultMarkdown inline text={task} />
          </button>
        ))}
      </div>
      {drafts.map((draft, index) => (
        <div key={draft.id} className="relative">
          <Textarea
            ref={(field) => {
              if (field && focusDraft.current === draft.id) {
                focusDraft.current = null;
                field.focus();
              }
            }}
            aria-label={`${t(kind === "performance" ? "test.task" : "test.check")} ${index + 1}`}
            placeholder={t(`test.${kind}Placeholder`)}
            maxLength={maxTaskLength}
            disabled={pending}
            value={draft.task}
            onChange={(event) => update(drafts.map((item) => item === draft ? { ...item, task: event.target.value } : item))}
            className="min-h-20 max-h-44 pr-10"
          />
          {drafts.length > 1 && (
            <Button
              type="button"
              size="icon-sm"
              variant="ghost"
              className="absolute top-1 right-1"
              aria-label={t("test.removeTask", index + 1)}
              disabled={pending}
              onClick={() => update(drafts.filter((item) => item !== draft))}
            >
              <XIcon aria-hidden="true" />
            </Button>
          )}
        </div>
      ))}
      <Button
        type="button" variant="ghost" size="sm" className="self-start"
        onClick={() => add("")}
        disabled={pending || full || drafts.some((item) => !item.task.trim())}
      >
        <PlusIcon aria-hidden="true" />
        {t("test.addTask")}
      </Button>
    </div>
  );
}

function emptyDrafts() {
  return { performance: [{ id: 0, task: "" }], codebase: [{ id: 0, task: "" }] };
}

export default function NewTestRing({ project, score, large }: {
  project: { id: string; label: string };
  score: number | null;
  large?: boolean;
}) {
  const { t, language } = useLanguage();
  const router = useRouter();
  const trigger = useRef<HTMLButtonElement>(null);
  const codebase = useSuggestions(project.id, "codebase");
  const performance = useSuggestions(project.id, "performance");
  const [open, setOpen] = useState(false);
  const [name, setName] = useState("");
  const [drafts, setDrafts] = useState(emptyDrafts);
  const [pending, setPending] = useState(false);
  const [failure, setFailure] = useState("");
  const [useAI, setUseAI] = useState(false);
  const [mcp, setMcp] = useState<McpSelection | null>(null);
  const tasks = testKinds.flatMap((kind) => drafts[kind].filter((item) => item.task.trim())
    .map((item) => ({ kind, task: item.task.trim() })));
  const hasCodebase = tasks.some(({ kind }) => kind === "codebase");
  const analyzeActions = hasCodebase && useAI;
  const ready = tasks.length > 0 && (!mcp || (mcp.tools.length > 0 && tasks.some(({ kind }) => kind === "performance")));

  function openDraft() {
    if (open) return;
    setName("");
    setDrafts(emptyDrafts());
    setUseAI(false);
    setFailure("");
    setOpen(true);
    void codebase.suggest((proposals) => {
      setDrafts((current) => ({
        ...current,
        codebase: proposals.map((task, id) => ({ id, task })),
      }));
    });
  }

  async function createTest() {
    if (pending || !ready) return;
    setPending(true);
    setFailure("");
    const id = encodeURIComponent(project.id);
    try {
      const response = await fetch(`/api/projects/${id}/tests`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name, tasks, analyzeActions, language, mcp: mcp ?? undefined }),
      });
      if (response.status === 401) {
        void router.replace("/sign-in");
        return;
      }
      if (!response.ok) {
        setFailure(response.status === 400 || response.status === 404 ? "test.error" : runError(response.status, analyzeActions));
        return;
      }
      const { readiness } = await response.json();
      setMcp(null);
      setOpen(false);
      void router.push(runPath(project.id, readiness.id));
    } catch {
      setFailure("test.error");
    } finally {
      setPending(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={(next) => {
      if (pending) return;
      if (!next) {
        codebase.reset();
        performance.reset();
        setMcp(null);
        setOpen(false);
      }
    }}>
      <TestRingButton
        score={score} large={large} label={project.label}
        trigger={trigger} open={open} onComplete={openDraft}
      />
      <DialogContent
        finalFocus={trigger}
        showCloseButton={false}
        className="top-1/2 max-h-[90dvh] max-w-xl -translate-y-1/2 gap-0 rounded-[var(--radius-surface)] motion-reduce:transition-none"
      >
        <form className="flex min-h-0 flex-col" onSubmit={(event) => { event.preventDefault(); void createTest(); }}>
          <div className="min-h-0 overflow-y-auto overscroll-contain p-5">
            <DialogTitle className="wrap-anywhere">{t("test.new")}</DialogTitle>
            <DialogDescription className="mt-1.5 wrap-anywhere">{t("test.description", project.label)}</DialogDescription>
            <label className="mt-4 flex flex-col gap-2 text-sm font-medium">
              {t("test.name")}
              <Input
                value={name}
                onChange={(event) => setName(event.target.value)}
                placeholder={t("test.general")}
                maxLength={120}
                disabled={pending}
              />
            </label>
            <Tabs defaultValue="codebase" className="mt-4 gap-5">
              <TabsList variant="line" className="h-auto! w-full border-b px-0 pb-1">
                {testKinds.map((kind) => {
                  const count = tasks.filter((task) => task.kind === kind).length;
                  return (
                    <TabsTrigger key={kind} value={kind} className="h-auto min-h-10 whitespace-normal">
                      {t(`test.${kind}`)}
                      {count > 0 && <span className="text-xs tabular-nums text-muted-foreground">{count}</span>}
                    </TabsTrigger>
                  );
                })}
              </TabsList>
              {testKinds.map((kind) => (
                <TabsContent key={kind} value={kind} keepMounted>
                  <p className="mb-3 text-xs leading-relaxed text-muted-foreground">
                    {t(kind === "codebase" ? "test.staticOnly" : "test.performanceOnly")}
                  </p>
                  {kind === "performance" && (
                    <div className="mb-4 border-b pb-3">
                      <McpSetup projectId={project.id} value={mcp} onChange={setMcp} pending={pending} />
                    </div>
                  )}
                  {kind === "codebase" && codebase.loading && !hasCodebase ? (
                    <div className="space-y-3">
                      <p role="status" className="font-medium">{t("test.suggesting")}</p>
                      <p className="text-xs leading-relaxed text-muted-foreground">{t("test.disclosure")}</p>
                      <Button type="button" variant="outline" size="sm" onClick={codebase.reset}>
                        {t("test.manual")}
                      </Button>
                    </div>
                  ) : (
                    <TaskEditor
                      kind={kind}
                      drafts={drafts[kind]}
                      proposals={kind === "codebase" ? codebase : performance}
                      update={(items) => setDrafts((current) => ({ ...current, [kind]: items }))}
                      pending={pending}
                    />
                  )}
                </TabsContent>
              ))}
            </Tabs>
            {hasCodebase && (
              <label className="mt-4 flex items-start gap-2 text-sm">
                <input
                  type="checkbox" className="mt-0.5 size-4 shrink-0 accent-foreground"
                  disabled={pending} checked={useAI} onChange={(event) => setUseAI(event.target.checked)}
                />
                <span>
                  {t("readiness.analyze")}
                  <span className="mt-1 block text-xs leading-relaxed text-muted-foreground">{t("readiness.disclosure")}</span>
                </span>
              </label>
            )}
          </div>
          {mcp && <p className="px-5 pb-3 text-xs text-muted-foreground" role="status">
            {t(ready ? "mcp.selected" : "mcp.required", mcp.tools.length)}
          </p>}
          {failure && <p role="alert" className="px-5 pb-3 text-sm">{t(failure)}</p>}
          <div className="flex flex-wrap items-center justify-end gap-2 border-t px-5 py-4">
            {tasks.length > 1 && (
              <span className="mr-auto text-xs text-muted-foreground" aria-live="polite">{t("test.taskCount", tasks.length)}</span>
            )}
            <DialogClose render={<Button type="button" variant="outline" disabled={pending} />}>
              {t("project.cancel")}
            </DialogClose>
            <Button type="submit" disabled={!ready || pending}>
              {t(pending ? "test.creating" : "test.create")}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
