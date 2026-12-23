const storageKey = "trace-cookie-consent";
const sidebarCookie = "sidebar_state";
export const loginMethodCookie = "trace_last_login_method";
const week = 60 * 60 * 24 * 7;

type Choice = "accepted" | "rejected";
let temporaryChoice: Choice | null = null;

export function readCookieChoice(): Choice | null {
  if (temporaryChoice) return temporaryChoice;
  try {
    const value = localStorage.getItem(storageKey);
    return value === "accepted" || value === "rejected" ? value : null;
  } catch {
    return null;
  }
}

export function subscribeCookieChoice(notify: () => void) {
  function onStorage(event: StorageEvent) {
    if (event.key === storageKey || event.key === null) {
      temporaryChoice = null;
      notify();
    }
  }
  window.addEventListener("storage", onStorage);
  window.addEventListener(storageKey, notify);
  window.addEventListener("pageshow", notify);
  return () => {
    window.removeEventListener("storage", onStorage);
    window.removeEventListener(storageKey, notify);
    window.removeEventListener("pageshow", notify);
  };
}

function writeCookie(name: string, value: boolean | null) {
  try {
    document.cookie = `${name}=${value ?? ""}; Path=/; Max-Age=${value === null ? 0 : week}; SameSite=Lax`;
  } catch {
    // Blocking cookies must not prevent saving consent or toggling the sidebar.
  }
}

export function saveCookieChoice(choice: Choice) {
  try {
    localStorage.setItem(storageKey, choice);
    temporaryChoice = null;
  } catch {
    // Storage may be blocked. Keep the decision for the current page.
    temporaryChoice = choice;
  }
  if (choice === "rejected") {
    writeCookie(sidebarCookie, null);
    writeCookie(loginMethodCookie, null);
  }
  window.dispatchEvent(new Event(storageKey));
}

export function rememberSidebar(open: boolean) {
  if (readCookieChoice() === "accepted") writeCookie(sidebarCookie, open);
}
