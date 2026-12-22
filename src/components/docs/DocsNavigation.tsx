import {
  ArrowRight, BookOpen, Bot, Braces, ChevronRight, Cloud, FileCheck2, GitCompareArrows,
  List, Menu, MessagesSquare, Plug, Search, SquareTerminal, Zap,
} from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/router";
import { useEffect, useRef, useState } from "react";
import { ThemeToggle } from "@/components/Header";
import { Dialog, DialogContent, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Sheet, SheetContent, SheetTitle, SheetTrigger } from "@/components/ui/sheet";
import { michroma, montserrat } from "@/fonts";
import { authClient } from "@/lib/auth-client";
import { docsUrl, guides, type Guide, type SearchEntry } from "@/lib/docs";

const icons = {
  "": BookOpen, quickstart: Zap, agents: Bot, checks: FileCheck2, scenarios: MessagesSquare,
  mcp: Plug, baselines: GitCompareArrows, cloud: Cloud, cli: SquareTerminal, node: Braces,
};

export function GuideLinks({ active, onNavigate }: { active: Guide; onNavigate?: () => void }) {
  return (
    <nav aria-label="Documentation" className="docs-links">
      {guides.map((guide, i) => {
        const Icon = icons[guide.slug];
        return (
          <div key={guide.slug}>
            {guide.group !== guides[i - 1]?.group && <h2>{guide.group}</h2>}
            <Link href={docsUrl(guide.slug)} onClick={onNavigate} aria-current={active === guide ? "page" : undefined}>
              <Icon aria-hidden="true" />{guide.title}
            </Link>
          </div>
        );
      })}
    </nav>
  );
}

function DocsSearch({ index }: { index: SearchEntry[] }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [selected, setSelected] = useState(0);
  const input = useRef<HTMLInputElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const words = query.toLowerCase().trim().split(/\s+/).filter(Boolean);
  const matches = index.filter(entry => {
    if (!words.length) return !entry.page;
    const text = `${entry.page} ${entry.title} ${entry.text}`.toLowerCase();
    return words.every(word => text.includes(word));
  }).sort((a, b) => {
    const score = (entry: SearchEntry) => words.filter(word => entry.title.toLowerCase().includes(word)).length;
    return score(b) - score(a);
  });

  useEffect(() => {
    function shortcut(event: KeyboardEvent) {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        setOpen(true);
        input.current?.select();
      }
    }
    window.addEventListener("keydown", shortcut);
    return () => window.removeEventListener("keydown", shortcut);
  }, []);

  function close() {
    setOpen(false);
    setQuery("");
    setSelected(0);
  }

  return (
    <Dialog open={open} onOpenChange={next => next ? setOpen(true) : close()}>
      <DialogTrigger className="docs-search-trigger" aria-label="Search documentation">
        <Search size={16} aria-hidden="true" />
        <span>Search docs...</span>
        <kbd>⌘ K</kbd>
      </DialogTrigger>
      <DialogContent className={`docs-search ${montserrat.variable}`} initialFocus={input}>
        <DialogTitle className="sr-only">Search documentation</DialogTitle>
        <div className="docs-search-field">
          <Search size={18} aria-hidden="true" />
          <input
            ref={input}
            role="combobox"
            aria-label="Search docs"
            aria-controls="docs-results"
            aria-expanded="true"
            aria-autocomplete="list"
            aria-activedescendant={matches.length ? `result-${selected}` : undefined}
            placeholder="Search docs..."
            value={query}
            onChange={event => {
              setQuery(event.target.value);
              setSelected(0);
              list.current?.scrollTo(0, 0);
            }}
            onKeyDown={event => {
              if (!matches.length || event.nativeEvent.isComposing) return;
              if (event.key === "Enter") {
                event.preventDefault();
                void router.push(matches[selected].href);
                close();
              } else if (event.key === "ArrowDown" || event.key === "ArrowUp") {
                event.preventDefault();
                const next = (selected + (event.key === "ArrowDown" ? 1 : -1) + matches.length) % matches.length;
                setSelected(next);
                list.current?.children[next]?.scrollIntoView({ block: "nearest" });
              }
            }}
          />
        </div>
        <div ref={list} id="docs-results" role="listbox" aria-label="Search results">
          {matches.map(({ href, title, page }, i) => (
            <Link
              key={href} href={href} role="option" id={`result-${i}`} aria-selected={selected === i}
              tabIndex={-1} onMouseMove={() => setSelected(i)} onClick={close}
            >
              <BookOpen size={16} aria-hidden="true" />
              <span>{page && <small>{page}</small>}{title}</span>
              {i === selected && <ArrowRight size={16} aria-hidden="true" />}
            </Link>
          ))}
        </div>
        {!matches.length && <p role="status">No matches. Try a command, a file name, or a topic.</p>}
      </DialogContent>
    </Dialog>
  );
}

export function DocsHeader({ active, index }: { active: Guide; index: SearchEntry[] }) {
  const { data: session } = authClient.useSession();
  const [open, setOpen] = useState(false);
  return (
    <header className="docs-header">
      <div>
        <div className="docs-brand">
          <Sheet open={open} onOpenChange={setOpen}>
            <SheetTrigger className="docs-mobile-menu" aria-label="Open documentation menu">
              <Menu size={20} aria-hidden="true" />
            </SheetTrigger>
            <SheetContent className={`docs-drawer ${montserrat.variable} ${michroma.variable}`} side="left">
              <SheetTitle>Docs</SheetTitle>
              <GuideLinks active={active} onNavigate={() => setOpen(false)} />
            </SheetContent>
          </Sheet>
          <Link href="/" className="header-logo" aria-label="TRACE home"><span>trace</span></Link>
          <span className="docs-brand-divider" aria-hidden="true" />
          <Link href="/docs"><span>Docs</span></Link>
        </div>
        <DocsSearch index={index} />
        <div className="header-actions">
          <ThemeToggle />
          <Link href={session ? "/dashboard" : "/sign-in"} className="header-cta">
            {session ? "Dashboard" : "Sign in"}
          </Link>
        </div>
      </div>
    </header>
  );
}

export function Contents({ sections }: { sections: { id: string; title: string }[] }) {
  const [current, setCurrent] = useState<string | undefined>(sections[0]?.id);
  useEffect(() => {
    const headings = sections.map(section => document.getElementById(section.id));
    function update() {
      const atEnd = window.innerHeight + window.scrollY >= document.documentElement.scrollHeight - 2;
      if (atEnd) {
        // Several anchors can share the last scroll position on a tall screen.
        const target = headings.find(h => h && h.id === location.hash.slice(1) && h.getBoundingClientRect().top >= 80);
        setCurrent(target?.id ?? (window.scrollY > 0 ? sections.at(-1)?.id : sections[0]?.id));
      } else {
        const above = headings.filter(h => h && h.getBoundingClientRect().top <= 130);
        setCurrent(above.at(-1)?.id ?? sections[0]?.id);
      }
    }
    update();
    window.addEventListener("hashchange", update);
    window.addEventListener("scroll", update, { passive: true });
    window.addEventListener("resize", update);
    return () => {
      window.removeEventListener("hashchange", update);
      window.removeEventListener("scroll", update);
      window.removeEventListener("resize", update);
    };
  }, [sections]);

  return (
    <nav className="docs-contents" aria-label="On this page">
      <h2><List size={16} aria-hidden="true" /> On this page</h2>
      {sections.map(({ title, id }) => (
        <a key={id} href={`#${id}`} aria-current={id === current ? "location" : undefined}>{title}</a>
      ))}
    </nav>
  );
}

export function GuidePager({ current }: { current: number }) {
  const back = guides[current - 1];
  const next = guides[current + 1];
  return (
    <nav className="docs-pager" aria-label="Adjacent guides">
      {back && <Link href={docsUrl(back.slug)} rel="prev"><ChevronRight size={15} aria-hidden="true" />{back.title}</Link>}
      {next && <Link href={docsUrl(next.slug)} rel="next">{next.title}<ChevronRight size={15} aria-hidden="true" /></Link>}
    </nav>
  );
}
