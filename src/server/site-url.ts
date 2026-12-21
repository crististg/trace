import { lookup } from "node:dns/promises";
import { isIP } from "node:net";
import { publicAddress } from "./mcp";

// Local development may point the runner at a site on this machine. Never in production.
export function privateHostsAllowed() {
  return process.env.NODE_ENV !== "production" && process.env.TRACE_RUNNER_ALLOW_PRIVATE === "1";
}

/** Normalizes a project's site URL, or returns null when it cannot be browsed. */
export function parseSiteUrl(input: unknown): string | null {
  if (typeof input !== "string" || input.length > 2048 || !URL.canParse(input.trim())) return null;
  const url = new URL(input.trim());
  if (url.protocol !== "https:" && url.protocol !== "http:") return null;
  if (url.username || url.password) return null;
  const host = url.hostname.replace(/^\[|\]$/g, "");
  if (!privateHostsAllowed() && (host === "localhost" || (isIP(host) && !publicAddress(host)))) return null;
  url.hash = "";
  return url.href;
}

const resolved = new Map<string, Promise<boolean>>();

/**
 * True when every address the host resolves to is public. The browser resolves names
 * itself, so this is a best-effort guard: production runners also need network egress
 * rules that block private ranges and cloud metadata endpoints.
 */
export function reachableHost(hostname: string): Promise<boolean> {
  if (privateHostsAllowed()) return Promise.resolve(true);
  const host = hostname.replace(/^\[|\]$/g, "");
  if (isIP(host)) return Promise.resolve(publicAddress(host));
  let result = resolved.get(host);
  if (!result) {
    result = lookup(host, { all: true, verbatim: true })
      .then((records) => records.length > 0 && records.every(({ address }) => publicAddress(address)))
      .catch(() => false);
    resolved.set(host, result);
    setTimeout(() => resolved.delete(host), 60_000).unref();
  }
  return result;
}
