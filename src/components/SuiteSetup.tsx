import { useEffect, useMemo, useRef, useState, type Ref } from "react";
import { useRouter } from "next/router";
import { validateSuite } from "agentexperience/core";
import { ArrowUpRightIcon, CircleCheckIcon, CircleXIcon, DownloadIcon, XIcon } from "lucide-react";
import { SourceReference } from "@/components/ResultEvidence";
import { McpSetup } from "@/components/McpPerformance";
import type { McpSelection } from "@/lib/performance";
import { Button, buttonVariants } from "@/components/ui/button";
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Field, FieldGroup, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Separator } from "@/components/ui/separator";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Textarea } from "@/components/ui/textarea";
import { useLanguage } from "@/lib/language";
import type { ReadinessRun } from "@/lib/readiness";
import { cn } from "@/lib/utils";

type Settings = { enabled: boolean; branches: string[]; workflow: string; projectId: string };
type Action = "settings" | "configure" | "run" | "generate";

function validateDraft(draft: string) {
  if (!draft.trim()) return null;
  try {
    const suite = validateSuite(JSON.parse(draft));
    return { json: JSON.stringify(suite, null, 2) + "\n" };
  } catch (error) {
    return { error: error instanceof Error ? error.message : "" };
  }
}

function DraftEditor({ editor, draft, setDraft, generate, pending }: {
  editor: Ref<HTMLTextAreaElement>;
  draft: string;
  setDraft: (draft: string) => void;
  generate: () => void;
  pending: Action | null;
}) {
  const { t } = useLanguage();
  const checked = useMemo(() => validateDraft(draft), [draft]);
  const invalid = checked !== null && !checked.json;
  return (
    <FieldGroup className="gap-3">
      <Field data-invalid={invalid} className="[--destructive:var(--foreground)]">
        <FieldLabel htmlFor="suite-draft">{t("suite.draft")}</FieldLabel>
        <Textarea
          ref={editor} id="suite-draft" value={draft} onChange={(event) => setDraft(event.target.value)}
          aria-invalid={invalid} aria-describedby="suite-validation" readOnly={pending === "generate"}
          autoComplete="off" autoCapitalize="none" autoCorrect="off" spellCheck={false}
          className="h-44 field-sizing-fixed resize-y overscroll-contain font-mono pointer-coarse:text-[16px]!"
        />
        <p id="suite-validation" role="status" className="text-xs leading-relaxed wrap-anywhere text-muted-foreground">
          {invalid ? `${t("suite.invalid")} ${checked.error}` : t(checked ? "suite.review" : "suite.disclosure")}
        </p>
      </Field>
      <div className="flex flex-wrap items-center gap-2">
        {!checked && (
          <Button type="button" variant="outline" onClick={generate} disabled={!!pending} aria-describedby="suite-validation">
            {t(pending === "generate" ? "test.suggesting" : "suite.generate")}
          </Button>
        )}
        {checked?.json && (
          <a className={buttonVariants({ variant: "outline" })} download="trace.json"
            href={`data:application/json;charset=utf-8,${encodeURIComponent(checked.json)}`}>
            <DownloadIcon data-icon="inline-start" aria-hidden="true" />
            {t("suite.download", "trace.json")}
          </a>
        )}
      </div>
    </FieldGroup>
  );
}

function WorkflowSettings({ settings, save, pending, saved, onEdit }: {
  settings: Settings;
  save: (values: Omit<Settings, "projectId">) => void;
  pending: Action | null;
  saved: boolean;
  onEdit: () => void;
}) {
  const { t } = useLanguage();
  return (
    <form className="flex flex-col gap-4" onChange={onEdit} onSubmit={(event) => {
      event.preventDefault();
      const form = new FormData(event.currentTarget);
      save({
        enabled: form.has("enabled"),
        branches: String(form.get("branches")).split(",").map((name) => name.trim()).filter(Boolean),
        workflow: String(form.get("workflow")).trim(),
      });
    }}>
      <p className="text-sm leading-relaxed">{t("suite.ciHint")}</p>
      <FieldGroup className="gap-3">
        <Field>
          <FieldLabel htmlFor="suite-branches">{t("suite.branches")}</FieldLabel>
          <Input id="suite-branches" name="branches" required defaultValue={settings.branches.join(", ")}
            disabled={!!pending} autoCapitalize="none" autoComplete="off" spellCheck={false} />
        </Field>
        <Field>
          <FieldLabel htmlFor="suite-workflow">{t("suite.workflow")}</FieldLabel>
          <Input id="suite-workflow" name="workflow" required defaultValue={settings.workflow || ".github/workflows/trace.yml"}
            disabled={!!pending} autoCapitalize="none" autoComplete="off" spellCheck={false} />
        </Field>
      </FieldGroup>
      <div className="flex flex-col items-start gap-2 text-xs leading-relaxed text-muted-foreground">
        <p>{t("suite.install")}</p>
        <a href="/api/trace-workflow" download="trace.yml" className={buttonVariants({ variant: "outline", size: "sm" })}>
          <DownloadIcon data-icon="inline-start" aria-hidden="true" />
          {t("suite.download", "trace.yml")}
        </a>
        <p className="mt-1">{t("suite.variables")}</p>
        <dl className="grid w-full gap-x-3 gap-y-1 font-mono wrap-anywhere text-foreground sm:grid-cols-[auto_1fr]">
          <dt>TRACE_PROJECT_ID</dt><dd className="select-all">{settings.projectId}</dd>
          <dt>TRACE_URL</dt><dd className="select-all">{window.location.origin}</dd>
        </dl>
      </div>
      <Separator />
      <div className="flex flex-wrap items-center justify-between gap-3">
        <label className="flex min-h-9 cursor-pointer items-center gap-2 font-medium">
          <input type="checkbox" name="enabled" defaultChecked={settings.enabled}
            className="size-4 shrink-0 accent-foreground" disabled={!!pending} />
          {t("suite.enable")}
        </label>
        <Button type="submit" disabled={!!pending}>{t(pending === "configure" ? "project.saving" : "project.save")}</Button>
      </div>
      {saved && <p role="status">{t(settings.enabled ? "suite.enabled" : "suite.disabled")}</p>}
    </form>
  );
}

export default function SuiteSetup({ projectId, repo }: { projectId: string; repo: string }) {
  const { t, language } = useLanguage();
  const router = useRouter();
  const [draft, setDraft] = useState("");
  const [mcp, setMcp] = useState<McpSelection | null>(null);
  const [settings, setSettings] = useState<Settings | null>(null);
  const [pending, setPending] = useState<Action | null>(null);
  const [failure, setFailure] = useState<{ action: Action; key: string } | null>(null);
  const [saved, setSaved] = useState(false);
  const editor = useRef<HTMLTextAreaElement>(null);
  const request = useRef<AbortController | null>(null);
  useEffect(() => () => request.current?.abort(), []);

  async function submit(action: Action, values?: Omit<Settings, "projectId">) {
    if (request.current) return;
    const controller = new AbortController();
    request.current = controller;
    setPending(action);
    setFailure(null);
    setSaved(false);
    const fail = (key = `suite.${action}Error`) => setFailure({ action, key });
    try {
      const response = await fetch(`/api/projects/${encodeURIComponent(projectId)}/suite`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action, ...values, ...(action === "generate" && { language }),
          ...(action === "run" && mcp && { mcp }) }),
        signal: controller.signal,
      });
      if (controller.signal.aborted) return;
      if (response.status === 401) {
        void router.replace("/sign-in");
        return;
      }
      if (!response.ok) {
        if (response.status === 409) return fail("test.githubAccess");
        if (response.status === 429) return fail("test.limited");
        if (action === "run" && response.status === 424) return fail("suite.mcpError");
        if (action === "generate" && response.status === 503) return fail("test.unconfigured");
        return fail();
      }
      const data = await response.json();
      if (controller.signal.aborted) return;
      if (action === "run") {
        const result = new URL(data.url, window.location.origin);
        if (result.origin !== window.location.origin || !result.pathname.startsWith("/dashboard/")) return fail();
        await router.push(result.pathname + result.search + result.hash);
      } else if (action === "generate") {
        if (!data.suite) return fail();
        setDraft(JSON.stringify(data.suite, null, 2));
        editor.current?.focus();
      } else {
        if (data.projectId !== projectId || !Array.isArray(data.branches) || typeof data.workflow !== "string" || typeof data.enabled !== "boolean") return fail();
        setSettings(data);
        setSaved(action === "configure");
      }
    } catch {
      if (!controller.signal.aborted) fail();
    } finally {
      if (!controller.signal.aborted) {
        request.current = null;
        setPending(null);
      }
    }
  }

  return (
    <Dialog onOpenChange={(open) => {
      if (open) {
        setSettings(null);
        void submit("settings");
      } else {
        request.current?.abort();
        request.current = null;
        setMcp(null);
        setPending(null);
      }
    }}>
      <DialogTrigger render={<Button type="button" size="sm" variant="outline" className="h-auto max-w-full min-h-8 whitespace-normal text-foreground pointer-coarse:min-h-11" />}>
        {t("suite.setup")}
      </DialogTrigger>
      <DialogContent showCloseButton={false} className={cn(
        "top-1/2 max-h-[90dvh] max-w-xl -translate-y-1/2 gap-0 rounded-[var(--radius-surface)]",
        "motion-reduce:scale-none! motion-reduce:transition-none contrast-more:border-foreground contrast-more:bg-popover!",
        "[@media(prefers-reduced-transparency:reduce)]:bg-popover! [@media(prefers-reduced-transparency:reduce)]:backdrop-filter-none!",
        "pointer-coarse:[&_button]:min-h-11 pointer-coarse:[&_a]:min-h-11 pointer-coarse:[&_input:not([type=checkbox])]:h-11 pointer-coarse:[&_input]:text-[16px]!",
        "[&_:is(button,a)]:h-auto [&_:is(button,a)]:min-h-8 [&_:is(button,a)]:max-w-full [&_:is(button,a)]:whitespace-normal",
      )}>
        <DialogHeader className="relative shrink-0 px-5 pt-5 pr-14">
          <DialogTitle>{t("suite.title")}</DialogTitle>
          <DialogDescription className="truncate">{repo}</DialogDescription>
          <DialogClose aria-label={t("suite.close")} render={<Button variant="ghost" size="icon" className="absolute top-3 right-3 pointer-coarse:size-11" />}>
            <XIcon aria-hidden="true" />
          </DialogClose>
        </DialogHeader>
        <div className="min-h-0 overflow-y-auto overscroll-contain p-5 pt-2 text-sm wrap-anywhere">
          <Tabs defaultValue="suite" className="gap-4">
            <TabsList variant="line" aria-label={t("suite.title")} className="h-auto! w-full border-b px-0 pb-1">
              <TabsTrigger className="h-auto min-h-10 whitespace-normal" value="suite">trace.json</TabsTrigger>
              <TabsTrigger className="h-auto min-h-10 whitespace-normal" value="ci">GitHub Actions</TabsTrigger>
            </TabsList>
            <TabsContent value="suite" keepMounted>
              <div className="flex flex-col items-start gap-3">
                <p id="suite-committed" className="leading-relaxed">{t("suite.committed")}</p>
                <McpSetup suite projectId={projectId} value={mcp} onChange={setMcp} pending={!!pending} />
                <Button type="button" onClick={() => submit("run")} disabled={!!pending || (!!mcp && !mcp.tools.length)} aria-describedby="suite-committed">
                  {t(pending === "run" ? "test.creating" : "suite.run")}
                </Button>
                {pending === "settings" && <p role="status">{t("suite.loading")}</p>}
                {failure?.action === "run" && <p role="alert">{t(failure.key)}</p>}
                <Separator className="my-1" />
                <DraftEditor editor={editor} draft={draft} setDraft={(value) => { setDraft(value); setFailure(null); }}
                  generate={() => submit("generate")} pending={pending} />
                {failure?.action === "generate" && <p role="alert">{t(failure.key)}</p>}
              </div>
            </TabsContent>
            <TabsContent value="ci" keepMounted>
              {settings ? (
                <WorkflowSettings key={JSON.stringify(settings)} settings={settings} pending={pending} saved={saved}
                  onEdit={() => { setSaved(false); setFailure(null); }}
                  save={(values) => submit("configure", values)} />
              ) : pending === "settings" ? (
                <p role="status">{t("suite.loading")}</p>
              ) : (
                <div className="flex flex-col items-start gap-3">
                  <p role="alert">{t(failure?.action === "settings" ? failure.key : "suite.settingsError")}</p>
                  <Button variant="outline" disabled={!!pending} onClick={() => submit("settings")}>{t("suite.retry")}</Button>
                </div>
              )}
              {failure?.action === "configure" && <p className="mt-3" role="alert">{t(failure.key)}</p>}
            </TabsContent>
          </Tabs>
        </div>
      </DialogContent>
    </Dialog>
  );
}

export function SuiteStatus({ passed }: { passed: boolean }) {
  const { t } = useLanguage();
  return (
    <span className="inline-flex items-center gap-1.5 text-xs font-medium">
      {passed ? <CircleCheckIcon aria-hidden="true" className="size-4 text-score-good" />
        : <CircleXIcon aria-hidden="true" className="size-4 text-score-low" />}
      {t(passed ? "suite.passed" : "suite.failed")}
    </span>
  );
}

export function SuiteResults({ run }: { run: ReadinessRun }) {
  const { t } = useLanguage();
  const suite = run.suite;
  if (!suite) return null;
  const failures = suite.results.filter((result) => !result.passed);
  const passes = suite.results.filter((result) => result.passed);
  return (
    <div className="flex flex-col gap-1 border-y py-3 text-sm wrap-anywhere">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <span className="font-medium tabular-nums">{t("suite.counts", failures.length, passes.length)}</span>
        {suite.workflowUrl?.startsWith("https://github.com/") && (
          <a href={suite.workflowUrl} target="_blank" rel="noopener noreferrer"
            className="inline-flex items-center gap-1 text-xs hover:underline focus-visible:underline">
            {t("suite.viewWorkflow")} <ArrowUpRightIcon aria-hidden="true" className="size-3.5" />
          </a>
        )}
      </div>
      <p className="text-xs text-muted-foreground">
        trace.json v{suite.version} · <code title={suite.hash}>{suite.hash.slice(0, 12)}</code> · {suite.evaluator}
      </p>
      <ul className="divide-y">
        {[...failures, ...passes].map((item) => (
          <li key={item.id} className="flex flex-col items-start gap-2 py-3 last:pb-0">
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
              <span className="font-medium">{item.name}</span>
              <SuiteStatus passed={item.passed} />
            </div>
            <dl className="grid gap-x-3 gap-y-1 text-sm sm:grid-cols-[auto_1fr]">
              <dt className="text-muted-foreground">{t("suite.expected")}</dt><dd className="whitespace-pre-wrap">{item.expected}</dd>
              <dt className="text-muted-foreground">{t("suite.observed")}</dt><dd className="whitespace-pre-wrap">{item.observed}</dd>
            </dl>
            {item.path && <SourceReference run={run} path={item.path} start={item.line} />}
          </li>
        ))}
      </ul>
    </div>
  );
}
