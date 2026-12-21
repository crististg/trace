import { lookup } from "node:dns";
import { isIP } from "node:net";
import { Readable } from "node:stream";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { McpExecutionError, type McpRunner } from "agentexperience/core";
import { checkTools, listTools, type CatalogTool } from "agentexperience/mcp";
import ipaddr from "ipaddr.js";
import { Agent, request } from "undici";
import { maxSelectedTools } from "@/lib/performance";

type Endpoint = { url: URL; token: string };

export function publicAddress(address: string) {
  const ip = ipaddr.parse(address);
  return ip.range() === "unicast" && (ip.kind() === "ipv4" || ip.match(ipaddr.parse("2000::"), 3));
}

export function parseEndpoint(input: unknown): Endpoint | null {
  if (!input || typeof input !== "object" || !("url" in input)) return null;
  const raw = "token" in input ? input.token : "";
  if (typeof raw !== "string" || raw.length > 4096 || /[^\x20-\x7e]/.test(raw)) return null;
  const token = raw.trim();
  if (token.includes(" ")) return null;
  if (typeof input.url !== "string" || input.url.length > 2048 || !URL.canParse(input.url)) return null;
  const url = new URL(input.url);
  if (url.username || url.password || url.hash) return null;
  // Local fixtures require an explicit, exact loopback endpoint on the dev server.
  const local = process.env.NODE_ENV !== "production" && url.hostname === "127.0.0.1"
    && url.protocol === "http:" && url.href === process.env.TRACE_LOCAL_MCP_URL;
  const host = url.hostname.replace(/^\[|\]$/g, "");
  if (!local && (url.protocol !== "https:" || (isIP(host) && !publicAddress(host)))) return null;
  return { url, token };
}

export function parseSelection(input: unknown) {
  const endpoint = parseEndpoint(input);
  if (!endpoint || !input || typeof input !== "object" || !("tools" in input)) return null;
  const tools = input.tools;
  if (!Array.isArray(tools) || !tools.length || tools.length > maxSelectedTools ||
      !tools.every((id) => typeof id === "string" && /^[a-f0-9]{64}$/.test(id)) ||
      new Set(tools).size !== tools.length) return null;
  return { ...endpoint, tools: new Set<string>(tools) };
}

function createDispatcher() {
  return new Agent({
    connections: 4,
    maxResponseSize: 1024 * 1024,
    connect: {
      timeout: 5000,
      // Validate the addresses handed to the socket, not a separate DNS preflight.
      lookup(host, options, done) {
        lookup(host, { ...options, all: true }, (error, records) => {
          if (error || !records.length || records.some(({ address }) => !publicAddress(address))) {
            return done(new Error("Unreachable MCP host"), "", 0);
          }
          if (options.all) return done(null, records);
          done(null, records[0].address, records[0].family);
        });
      },
    },
  });
}

export function suiteMcp(selection: NonNullable<ReturnType<typeof parseSelection>>): McpRunner {
  return async checks => {
    const signal = AbortSignal.timeout(50000);
    try {
      return await withMcp(selection, signal, (client, catalog) => {
        const approved = catalog.filter(tool => tool.readOnly && selection.tools.has(tool.fingerprint));
        if (approved.length !== selection.tools.size) throw new McpExecutionError("Review the tool selection again");
        return checkTools(client, approved, checks, signal);
      });
    } catch {
      throw new McpExecutionError("Could not complete the approved MCP checks");
    }
  };
}

export async function withMcp<T>(
  endpoint: Endpoint,
  signal: AbortSignal,
  run: (client: Client, tools: CatalogTool[]) => Promise<T>,
): Promise<T> {
  const { url, token } = endpoint;
  const dispatcher = createDispatcher();
  const client = new Client({ name: "trace", version: "0.1.0" });
  const transport = new StreamableHTTPClientTransport(url, {
    // Keep redirects, including same-origin ones, out of the credential path.
    requestInit: { redirect: "error" },
    fetch: async (target, init = {}) => {
      const method = init.method;
      if (String(target) !== url.href || (method !== "POST" && method !== "GET" && method !== "DELETE")) {
        throw new Error("Unexpected MCP request");
      }
      const headers = new Headers(init.headers);
      if (token) headers.set("authorization", `Bearer ${token}`);
      const signals = [signal, AbortSignal.timeout(method === "DELETE" ? 1500 : 12000)];
      if (init.signal) signals.push(init.signal);
      const response = await request(url, {
        dispatcher, method, headers: Object.fromEntries(headers),
        body: typeof init.body === "string" ? init.body : undefined,
        signal: AbortSignal.any(signals),
      });
      const responseHeaders = new Headers();
      for (const key of ["content-type", "mcp-session-id"]) {
        const value = response.headers[key];
        if (typeof value === "string") responseHeaders.set(key, value);
      }
      const status = response.statusCode;
      if (status >= 300 || status === 204 || status === 202) {
        await response.body.dump();
        if (status >= 300 && status < 400) throw new Error("Unexpected MCP redirect");
        return new Response(null, { status, headers: responseHeaders });
      }
      return new Response(Readable.toWeb(response.body) as ReadableStream, { status, headers: responseHeaders });
    },
  });
  try {
    const options = { signal, timeout: 10000 };
    await client.connect(transport, options);
    return await run(client, await listTools(client, url, token, signal));
  } finally {
    if (transport.sessionId) await transport.terminateSession().catch(() => {});
    await client.close().catch(() => {});
    await dispatcher.destroy();
  }
}
