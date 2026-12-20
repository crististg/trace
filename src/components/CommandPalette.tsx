"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/router";
import {
  ClockIcon,
  FolderIcon,
  HomeIcon,
  LinkIcon,
  SearchIcon,
  SettingsIcon,
  SlidersHorizontalIcon,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { useLanguage } from "@/lib/language";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogTrigger } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";

type ProjectItem = {
  id: string;
  label: string;
  description: string;
  repo?: string;
};

type HistoryItem = {
  id: string;
  label: string;
  href: string;
};

type ResultItem = {
  id: string;
  href: string;
  label: string;
  subtitle?: string;
  kind: "nav" | "project" | "history";
  icon: React.ReactNode;
};

function useCommandPaletteShortcut(setOpen: (open: boolean) => void) {
  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      const target = event.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === "INPUT" ||
          target.tagName === "TEXTAREA" ||
          target.tagName === "SELECT" ||
          target.isContentEditable)
      ) {
        return;
      }
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        setOpen(true);
      }
    }

    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [setOpen]);
}

function ResultItemRow({
  item,
  selected,
  onClick,
}: {
  item: ResultItem;
  selected: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      data-selected={selected}
      className={cn(
        "flex w-full items-center gap-3 rounded-md px-3 py-2.5 text-left text-sm outline-none select-none hover:bg-accent hover:text-accent-foreground focus:bg-accent focus:text-accent-foreground data-[selected=true]:bg-accent data-[selected=true]:text-accent-foreground",
      )}
      onClick={onClick}
    >
      <span className="flex size-7 shrink-0 items-center justify-center rounded-md bg-muted text-muted-foreground">
        {item.icon}
      </span>
      <span className="flex min-w-0 flex-col">
        <span className="truncate font-medium">{item.label}</span>
        {item.subtitle ? (
          <span className="truncate text-xs text-muted-foreground">{item.subtitle}</span>
        ) : null}
      </span>
    </button>
  );
}

function ResultGroup({
  title,
  children,
}: {
  title: string;
  children: React.ReactNode;
}) {
  return (
    <div className="flex flex-col gap-1 px-2 pb-2">
      <span className="px-3 py-1.5 text-xs font-medium text-muted-foreground uppercase tracking-wide">
        {title}
      </span>
      {children}
    </div>
  );
}

export default function CommandPalette({
  projects,
  history,
}: {
  projects: ProjectItem[];
  history: HistoryItem[];
}) {
  const { t } = useLanguage();
  const router = useRouter();
  const [open, setOpenState] = useState(false);
  const [query, setQuery] = useState("");
  const [selectedIndex, setSelectedIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);

  const setOpen = useCallback(
    (next: boolean) => {
      setOpenState(next);
      if (next) {
        setQuery("");
        setSelectedIndex(0);
        setTimeout(() => inputRef.current?.focus(), 0);
      }
    },
    [],
  );

  useCommandPaletteShortcut(setOpen);

  const navItems: ResultItem[] = useMemo(
    () => [
      {
        id: "nav-home",
        href: "/dashboard",
        label: t("nav.home"),
        kind: "nav",
        icon: <HomeIcon className="size-4" />,
      },
      {
        id: "nav-projects",
        href: "/dashboard/projects",
        label: t("nav.projects"),
        kind: "nav",
        icon: <FolderIcon className="size-4" />,
      },
      {
        id: "nav-settings",
        href: "/settings",
        label: t("nav.settings"),
        kind: "nav",
        icon: <SettingsIcon className="size-4" />,
      },
      {
        id: "nav-preferences",
        href: "/settings/preferences",
        label: t("nav.preferences"),
        kind: "nav",
        icon: <SlidersHorizontalIcon className="size-4" />,
      },
      {
        id: "nav-connections",
        href: "/settings/connections",
        label: t("connections.title"),
        kind: "nav",
        icon: <LinkIcon className="size-4" />,
      },
    ],
    [t],
  );

  const projectItems: ResultItem[] = useMemo(
    () =>
      projects.map((project) => ({
        id: `project-${project.id}`,
        href: `/dashboard/projects/${project.id}`,
        label: project.label.trim() || t("project.new"),
        subtitle: project.description,
        kind: "project",
        icon: <FolderIcon className="size-4" />,
      })),
    [projects, t],
  );

  const historyItems: ResultItem[] = useMemo(
    () =>
      history.map((item) => ({
        id: `history-${item.id}`,
        href: item.href,
        label: item.label,
        kind: "history",
        icon: <ClockIcon className="size-4" />,
      })),
    [history],
  );

  const normalizedQuery = query.trim().toLowerCase();

  const filteredNav = useMemo(
    () =>
      normalizedQuery
        ? navItems.filter((item) => item.label.toLowerCase().includes(normalizedQuery))
        : navItems,
    [navItems, normalizedQuery],
  );

  const filteredProjects = useMemo(
    () =>
      normalizedQuery
        ? projectItems.filter(
            (item) =>
              item.label.toLowerCase().includes(normalizedQuery) ||
              item.subtitle?.toLowerCase().includes(normalizedQuery),
          )
        : projectItems,
    [projectItems, normalizedQuery],
  );

  const filteredHistory = useMemo(
    () =>
      normalizedQuery
        ? historyItems.filter((item) => item.label.toLowerCase().includes(normalizedQuery))
        : historyItems,
    [historyItems, normalizedQuery],
  );

  const flatResults = useMemo(
    () => [...filteredNav, ...filteredProjects, ...filteredHistory],
    [filteredNav, filteredProjects, filteredHistory],
  );

  function navigate(href: string) {
    setOpen(false);
    router.push(href);
  }

  function handleKeyDown(event: React.KeyboardEvent<HTMLInputElement>) {
    if (event.key === "ArrowDown") {
      event.preventDefault();
      setSelectedIndex((index) => (index + 1) % flatResults.length);
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      setSelectedIndex((index) => (index - 1 + flatResults.length) % flatResults.length);
    } else if (event.key === "Enter") {
      event.preventDefault();
      const item = flatResults[selectedIndex];
      if (item) navigate(item.href);
    }
  }

  const hasResults =
    filteredNav.length > 0 || filteredProjects.length > 0 || filteredHistory.length > 0;

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger
        render={
          <Button
            variant="outline"
            className="h-9 w-full min-w-0 max-w-full shrink justify-between gap-2 overflow-hidden px-3 text-sm font-normal text-muted-foreground hover:bg-accent hover:text-accent-foreground"
          />
        }
      >
        <span className="flex min-w-0 flex-1 items-center gap-2">
          <SearchIcon className="size-4 shrink-0" />
          <span className="truncate">{t("search.trigger")}</span>
        </span>
        <kbd className="hidden shrink-0 items-center rounded border bg-muted px-1.5 py-0.5 text-[10px] font-medium tracking-wide md:inline-flex">
          ⌘K
        </kbd>
      </DialogTrigger>
      <DialogContent showCloseButton={false} className="top-[12%] gap-0 p-0">
        <div className="flex items-center gap-3 border-b px-4 py-3">
          <SearchIcon className="size-5 shrink-0 text-muted-foreground" />
          <Input
            ref={inputRef}
            value={query}
            onChange={(event) => {
              setQuery(event.target.value);
              setSelectedIndex(0);
            }}
            onKeyDown={handleKeyDown}
            placeholder={t("search.input")}
            className="h-auto border-0 bg-transparent p-0 text-base shadow-none focus-visible:ring-0"
          />
        </div>
        <div className="no-scrollbar max-h-[min(28rem,60vh)] overflow-x-hidden overflow-y-auto overscroll-contain">
          {hasResults ? (
            <div className="flex flex-col gap-1 py-2">
              {filteredNav.length > 0 && (
                <ResultGroup title={t("search.navigation")}>
                  {filteredNav.map((item) => (
                    <ResultItemRow
                      key={item.id}
                      item={item}
                      selected={flatResults[selectedIndex]?.id === item.id}
                      onClick={() => navigate(item.href)}
                    />
                  ))}
                </ResultGroup>
              )}
              {filteredProjects.length > 0 && (
                <ResultGroup title={t("search.projects")}>
                  {filteredProjects.map((item) => (
                    <ResultItemRow
                      key={item.id}
                      item={item}
                      selected={flatResults[selectedIndex]?.id === item.id}
                      onClick={() => navigate(item.href)}
                    />
                  ))}
                </ResultGroup>
              )}
              {filteredHistory.length > 0 && (
                <ResultGroup title={t("search.history")}>
                  {filteredHistory.map((item) => (
                    <ResultItemRow
                      key={item.id}
                      item={item}
                      selected={flatResults[selectedIndex]?.id === item.id}
                      onClick={() => navigate(item.href)}
                    />
                  ))}
                </ResultGroup>
              )}
            </div>
          ) : (
            <div className="flex items-center justify-center px-4 py-10 text-sm text-muted-foreground">
              {t("search.noResults")}
            </div>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
