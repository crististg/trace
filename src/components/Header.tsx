import { ArrowRight, Moon, Sun } from "lucide-react";
import Link from "next/link";
import { useEffect, useState } from "react";
import { flushSync } from "react-dom";
import { authClient } from "@/lib/auth-client";

const links = [
  { href: "/docs", label: "Docs" },
  { href: "https://www.npmjs.com/package/trace", label: "npm", external: true },
  { href: "/extension", label: "Extension" },
  { href: "/pricing", label: "Pricing" },
];

type ThemeName = "light" | "dark";

const themeCanvas = { light: "#fbfbfb", dark: "#000000" } as const;
let themeWiping = false;

function applyTheme(next: ThemeName, setTheme: (theme: ThemeName) => void) {
  document.documentElement.dataset.theme = next;
  document.documentElement.classList.toggle("dark", next === "dark");
  localStorage.setItem("theme", next);
  setTheme(next);
}

function revealFrom(origin: HTMLElement, next: ThemeName, update: () => void) {
  const motion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const root = document as Document & {
    startViewTransition?: (callback: () => void) => { finished: Promise<void> };
  };

  if (motion) {
    update();
    return;
  }

  if (themeWiping) return;

  if (!root.startViewTransition) {
    growFromButton(origin, next, update);
    return;
  }

  const rect = origin.getBoundingClientRect();
  const x = rect.left + rect.width / 2;
  const y = rect.top + rect.height / 2;
  const end = Math.hypot(Math.max(x, window.innerWidth - x), Math.max(y, window.innerHeight - y));
  const html = document.documentElement;
  html.style.setProperty("--theme-x", `${x}px`);
  html.style.setProperty("--theme-y", `${y}px`);
  html.style.setProperty("--theme-end", `${Math.ceil(end)}px`);
  html.classList.add("theme-changing");
  themeWiping = true;
  const transition = root.startViewTransition(() => {
    flushSync(update);
  });
  transition.finished.finally(() => {
    html.classList.remove("theme-changing");
    themeWiping = false;
  });
}

function growFromButton(origin: HTMLElement, next: ThemeName, update: () => void) {
  const rect = origin.getBoundingClientRect();
  const x = rect.left + rect.width / 2;
  const y = rect.top + rect.height / 2;
  const radius = Math.hypot(Math.max(x, window.innerWidth - x), Math.max(y, window.innerHeight - y));
  const size = radius * 2;
  const wipe = document.createElement("div");
  wipe.className = "theme-wipe";
  wipe.style.width = `${size}px`;
  wipe.style.height = `${size}px`;
  wipe.style.left = `${x - radius}px`;
  wipe.style.top = `${y - radius}px`;
  wipe.style.background = themeCanvas[next];
  themeWiping = true;
  document.body.appendChild(wipe);
  let finished = false;
  const finish = () => {
    if (finished) return;
    finished = true;
    flushSync(update);
    wipe.remove();
    themeWiping = false;
  };
  wipe.addEventListener("animationend", finish);
  window.setTimeout(finish, 800);
  requestAnimationFrame(() => {
    wipe.dataset.run = "true";
  });
}

function ThemeToggle() {
  const [theme, setTheme] = useState<ThemeName | null>(null);

  useEffect(() => {
    const stored = document.documentElement.dataset.theme;
    if (stored === "light" || stored === "dark") {
      setTheme(stored);
      return;
    }

    const media = window.matchMedia("(prefers-color-scheme: dark)");
    const apply = () => setTheme(media.matches ? "dark" : "light");
    apply();
    media.addEventListener("change", apply);
    return () => media.removeEventListener("change", apply);
  }, []);

  function choose(next: ThemeName, origin: HTMLElement) {
    revealFrom(origin, next, () => applyTheme(next, setTheme));
  }

  const isDark = theme === "dark";

  return (
    <button
      type="button"
      className="theme-toggle"
      aria-label={isDark ? "Switch to light theme" : "Switch to dark theme"}
      aria-pressed={isDark}
      onClick={(event) => choose(isDark ? "light" : "dark", event.currentTarget)}
    >
      {isDark ? <Moon size={18} strokeWidth={1.75} /> : <Sun size={18} strokeWidth={1.75} />}
    </button>
  );
}

export default function Header() {
  const { data: session } = authClient.useSession();

  return (
    <header className="site-header relative z-10 px-4 pt-4 sm:px-8">
      <div className="mx-auto flex h-12 max-w-6xl items-center justify-between gap-4">
        <a href="/" className="header-logo">
          trace
        </a>
        <div className="header-actions">
          <ThemeToggle />
          <Link href={session ? "/dashboard" : "/sign-in"} className="header-cta">
            {session ? "Dashboard" : "Sign in"}
            {session && <ArrowRight aria-hidden="true" />}
          </Link>
        </div>
      </div>
      <nav className="header-panel" aria-label="Primary">
        {links.map((link) => (
          <a
            key={link.label}
            href={link.href}
            {...(link.external
              ? { target: "_blank", rel: "noreferrer" }
              : {})}
          >
            {link.label}
          </a>
        ))}
      </nav>
    </header>
  );
}
