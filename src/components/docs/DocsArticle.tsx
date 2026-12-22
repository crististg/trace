import { ArrowRight, Check, Copy, Download, FileCode2, Link2, Terminal } from "lucide-react";
import Link from "next/link";
import { useEffect, useState } from "react";
import Markdown, { type Components } from "react-markdown";
import type { readDocs } from "@/server/docs";

type Page = Awaited<ReturnType<typeof readDocs>>["page"];

function CopyButton({ text, label }: { text: string; label: string }) {
  const [status, setStatus] = useState("");
  useEffect(() => {
    if (!status) return;
    const timer = window.setTimeout(() => setStatus(""), 2200);
    return () => window.clearTimeout(timer);
  }, [status]);

  return (
    <button
      type="button" className="docs-copy" aria-label={label}
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(text);
          setStatus("Copied");
        } catch {
          setStatus("Copy failed");
        }
      }}
    >
      {status === "Copied" ? <Check size={15} /> : <Copy size={15} />}
      <span aria-live="polite">{status || (label === "Copy code" ? "" : label)}</span>
    </button>
  );
}

export function PageTools({ page, agents }: { page: Page; agents: string }) {
  const text = [`# ${page.title}`, page.intro, ...page.sections.map(s => `## ${s.title}\n\n${s.body}`)]
    .filter(Boolean).join("\n\n");
  return (
    <div className="docs-tools">
      <CopyButton text={text} label="Copy page" />
      <a href={`data:text/markdown;charset=utf-8,${encodeURIComponent(agents)}`} download="AGENTS.md">
        <Download size={15} aria-hidden="true" /> AGENTS.md
      </a>
    </div>
  );
}

function JsonCode({ text }: { text: string }) {
  return text.split(/("(?:\\.|[^"\\])*"\s*:?|\b(?:true|false|null|\d+)\b)/g).map((token, i) => {
    if (i % 2 === 0) return token;
    const kind = token.endsWith(":") ? "key" : token.startsWith('"') ? "string" : "value";
    return <span key={i} className={`docs-${kind}`}>{token}</span>;
  });
}

const languages: Record<string, string> = { sh: "Terminal", json: "JSON", ts: "TypeScript", js: "JavaScript" };
const components: Components = {
  pre({ node, children }) {
    const code = node?.children[0];
    if (code?.type !== "element" || code.children[0]?.type !== "text") return <pre>{children}</pre>;
    const text = code.children[0].value.replace(/\n$/, "");
    const language = String(code.properties.className ?? "").replace(/^language-/, "");
    const label = language === "json" && text.includes('"version"')
      ? text.includes('"scenario"') ? "trace.prompts.json" : "trace.json"
      : languages[language] ?? language;
    const Icon = language === "sh" ? Terminal : FileCode2;
    return (
      <div className="docs-code">
        <div><Icon size={15} aria-hidden="true" />{label}<CopyButton text={text} label="Copy code" /></div>
        <pre tabIndex={0} aria-label={label}><code>{language === "json" ? <JsonCode text={text} /> : text}</code></pre>
      </div>
    );
  },
  a: ({ href, children }) => href?.startsWith("/docs")
    ? <Link href={href}>{children}</Link> : <a href={href}>{children}</a>,
};

function SetupDrawing({ cloud }: { cloud: boolean }) {
  return (
    <svg className="docs-drawing" viewBox="0 0 300 112" fill="none" stroke="currentColor" strokeLinejoin="round" aria-hidden="true">
      <g stroke="var(--line)" strokeDasharray="3 4">
        {[-2, -1, 0, 1, 2].map(i => (
          <path key={i} d="M-10 -12 310 148 M-10 148 310 -12" transform={`translate(0 ${i * 26})`} />
        ))}
      </g>
      {cloud ? (
        <>
          <path d="M150 59v18m-27-13v9l-28 14m82-23v9l28 14" />
          <path d="M122 67a16 16 0 0 1 0-32 26 26 0 0 1 50-4 18 18 0 1 1 6 36Z" fill="var(--background)" />
          <path d="M122 62a16 16 0 0 1 0-32 26 26 0 0 1 50-4 18 18 0 1 1 6 36Z" fill="var(--docs-surface)" />
          <path d="M150 49V28m-8 8 8-8 8 8" stroke="var(--docs-accent)" strokeWidth="2" />
          {[95, 150, 205].map(x => (
            <g key={x} transform={`translate(${x} ${x === 150 ? 79 : 89})`}>
              <path d="M-10 0v4L0 9l10-5V0" fill="var(--background)" />
              <path d="M-10 0 0-5 10 0 0 5Z" fill={x === 150 ? "var(--docs-accent)" : "var(--docs-surface)"} />
            </g>
          ))}
        </>
      ) : (
        <g transform="matrix(1 -.34 0 1 108 40)">
          <rect x="-6" y="-5" width="90" height="59" rx="4" fill="var(--background)" />
          <rect width="90" height="59" rx="4" fill="var(--docs-surface)" />
          <path d="M0 13h90" />
          {[8, 15, 22].map(x => <circle key={x} cx={x} cy="6.5" r="1" fill="currentColor" />)}
          <path d="m16 26 10 9-10 9m17 0h16" stroke="var(--docs-accent)" strokeWidth="2.5" />
        </g>
      )}
    </svg>
  );
}

const setup: Components = {
  ul: ({ children }) => <div className="docs-cards">{children}</div>,
  li: ({ children }) => <div>{children}</div>,
  a: ({ href, children }) => (
    <Link href={href!}>
      <SetupDrawing cloud={href === "/docs/cloud"} />
      {children}<ArrowRight size={16} aria-hidden="true" />
    </Link>
  ),
};

export function DocsArticle({ page, overview }: { page: Page; overview: boolean }) {
  return (
    <article className="docs-article">
      <h1>{page.title}</h1>
      {page.intro && <Markdown components={components}>{page.intro}</Markdown>}
      {page.sections.map(({ title, id, body }) => (
        <section key={id} aria-labelledby={id}>
          <h2 id={id}>
            <a href={`#${id}`}>{title}<Link2 size={16} aria-hidden="true" /></a>
          </h2>
          <Markdown components={overview && id === "get-started" ? setup : components}>{body}</Markdown>
        </section>
      ))}
    </article>
  );
}
