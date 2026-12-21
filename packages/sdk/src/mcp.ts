import { createHash } from "node:crypto";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { CallToolResultSchema, ListToolsResultSchema, type CallToolResult, type Tool } from "@modelcontextprotocol/sdk/types.js";
import { McpExecutionError, type McpAssertion, type McpOutcome, type McpRunner } from "./core.js";

export type CatalogTool = {
  name: string;
  description: string;
  inputSchema: Tool["inputSchema"];
  fingerprint: string;
  readOnly: boolean;
};

// Use the same definition fingerprints for dashboard discovery and execution.
export async function listTools(client: Client, url: URL, token: string, signal: AbortSignal) {
  const tools: CatalogTool[] = [];
  const names = new Set<string>();
  const cursors = new Set<string>();
  let cursor: string | undefined;
  do {
    const page = await client.request({ method: "tools/list", params: { cursor } },
      ListToolsResultSchema, { signal, timeout: 10000 });
    for (const tool of page.tools) {
      const { name, description = "", inputSchema, annotations } = tool;
      if (!name || name.length > 128 || names.has(name) || names.size >= 512) {
        throw new McpExecutionError("Invalid MCP catalog");
      }
      names.add(name);
      if (annotations?.destructiveHint || tool.execution?.taskSupport === "required") continue;
      if (token && JSON.stringify(tool).includes(token)) continue;
      const fingerprint = createHash("sha256")
        .update(JSON.stringify([url.href, name, description, inputSchema, annotations]))
        .digest("hex");
      tools.push({ name, description: description.slice(0, 800), inputSchema, fingerprint,
        readOnly: annotations?.readOnlyHint === true });
    }
    cursor = page.nextCursor;
    if (cursor) {
      if (cursors.has(cursor) || cursors.size >= 15) throw new McpExecutionError("Invalid MCP pagination");
      cursors.add(cursor);
    }
  } while (cursor);
  return tools;
}

function compare(result: CallToolResult, expect: McpAssertion["expect"]): McpOutcome {
  if (result.isError) return "tool-error";
  if ("textContains" in expect) {
    const text = result.content.filter(item => item.type === "text");
    if (!text.length) return "missing";
    return text.some(item => item.text.includes(expect.textContains)) ? "matched" : "mismatch";
  }
  let value: unknown = result.structuredContent;
  for (const key of expect.path) {
    if (!value || typeof value !== "object" || !Object.hasOwn(value, key) ||
        (Array.isArray(value) && !/^(0|[1-9]\d*)$/.test(key))) return "missing";
    value = (value as Record<string, unknown>)[key];
  }
  return value === expect.equals ? "matched" : "mismatch";
}

export async function checkTools(client: Client, approved: CatalogTool[], checks: McpAssertion[], signal: AbortSignal) {
  const names = new Set(approved.filter(tool => tool.readOnly).map(tool => tool.name));
  // Preflight the entire suite. No earlier call should run if a later one lacks approval.
  if (checks.length > 8 || checks.some(check => !names.has(check.tool))) {
    throw new McpExecutionError("Approve all required read-only MCP tools before running");
  }
  const outcomes: McpOutcome[] = [];
  for (const check of checks) {
    signal.throwIfAborted();
    const result = await client.request({
      method: "tools/call", params: { name: check.tool, arguments: check.arguments },
    }, CallToolResultSchema, { signal, timeout: 10000 });
    outcomes.push(compare(result, check.expect));
  }
  return outcomes;
}

// Node CLI only. Cloud uses its own address-filtering dispatcher and fingerprint approvals.
export function localMcp(options: { url: string; token?: string; allowTools: string[] }): McpRunner {
  const { token = "" } = options;
  if (!URL.canParse(options.url)) throw new McpExecutionError("Set TRACE_MCP_URL to an authorized sandbox");
  const url = new URL(options.url);
  if (url.username || url.password || url.hash || (url.protocol !== "https:" &&
      !(url.protocol === "http:" && url.hostname === "127.0.0.1"))) {
    throw new McpExecutionError("Use HTTPS or an HTTP sandbox on 127.0.0.1");
  }
  const allowed = new Set(options.allowTools);
  return async checks => {
    if (checks.some(check => !allowed.has(check.tool))) throw new McpExecutionError("Missing --allow-tool approval");
    const signal = AbortSignal.timeout(50000);
    const client = new Client({ name: "agentexperience", version: "0.1.0" });
    const transport = new StreamableHTTPClientTransport(url, {
      fetch: async (target, init = {}) => {
        if (String(target) !== url.href || !["POST", "GET", "DELETE"].includes(init.method ?? "")) {
          throw new McpExecutionError("Unexpected MCP request");
        }
        const headers = new Headers(init.headers);
        if (token) headers.set("Authorization", `Bearer ${token}`);
        const signals = [signal, AbortSignal.timeout(init.method === "DELETE" ? 1500 : 12000)];
        if (init.signal) signals.push(init.signal);
        const response = await fetch(url, { ...init, headers, redirect: "error", signal: AbortSignal.any(signals) });
        if (!response.body) return response;
        let size = 0;
        const body = response.body.pipeThrough(new TransformStream<Uint8Array, Uint8Array>({
          transform(chunk, controller) {
            size += chunk.length;
            if (size > 1024 * 1024) throw new McpExecutionError("MCP response too large");
            controller.enqueue(chunk);
          },
        }));
        return new Response(body, { status: response.status, headers: response.headers });
      },
    });
    try {
      await client.connect(transport, { signal, timeout: 10000 });
      const catalog = await listTools(client, url, token, signal);
      return await checkTools(client, catalog.filter(tool => allowed.has(tool.name)), checks, signal);
    } catch (error) {
      if (error instanceof McpExecutionError) throw error;
      throw new McpExecutionError("MCP request failed. Check sandbox access and tool definitions.");
    } finally {
      if (transport.sessionId) await transport.terminateSession().catch(() => {});
      await client.close().catch(() => {});
    }
  };
}
