import { ArrowUpRightIcon, FileCode2Icon } from "lucide-react";
import { useLanguage } from "@/lib/language";
import type { ReadinessRun } from "@/lib/readiness";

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
