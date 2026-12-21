import { once } from "node:events";
import { createServer } from "node:http";

// Exercise real HTTP, pagination, MCP session headers, JSON and SSE responses.
export async function mcpFixture(t) {
  const calls = [];
  const methods = [];
  const token = "fixture-bearer-value";
  const product = {
    name: "product.find", description: "Find a product",
    annotations: { readOnlyHint: true },
    inputSchema: { type: "object", properties: { query: { type: "string" } }, required: ["query"] },
  };
  const server = createServer(async (req, res) => {
    if (req.headers.authorization !== `Bearer ${token}`) return res.writeHead(401).end();
    if (req.method === "GET") return res.writeHead(405).end();
    if (req.method === "DELETE") {
      methods.push("delete");
      return res.writeHead(204).end();
    }
    let body = "";
    for await (const chunk of req) body += chunk;
    const { method, id, params } = JSON.parse(body);
    methods.push(method);
    const reply = (result, sse = false) => {
      const json = JSON.stringify({ jsonrpc: "2.0", id, result });
      res.setHeader("Content-Type", sse ? "text/event-stream" : "application/json");
      res.end(sse ? `event: message\ndata: ${json}\n\n` : json);
    };
    if (method === "initialize") {
      res.setHeader("Mcp-Session-Id", "test-session");
      return reply({
        protocolVersion: params.protocolVersion, capabilities: { tools: {} },
        serverInfo: { name: "test-store", version: "1" },
      });
    }
    if (req.headers["mcp-session-id"] !== "test-session") return res.writeHead(400).end();
    if (method === "notifications/initialized") return res.writeHead(202).end();
    if (method === "tools/list") {
      return params.cursor === "more"
        ? reply({ tools: [product] }, true)
        : reply({ tools: [
            { name: "catalog", inputSchema: { type: "object" } },
            { name: "remove", inputSchema: { type: "object" }, annotations: { destructiveHint: true } },
          ], nextCursor: "more" });
    }
    if (method === "tools/call") {
      calls.push(params);
      return reply({
        isError: params.arguments.query === "missing",
        ...(params.arguments.query === "structured" && {
          structuredContent: { products: [{ inStock: true, count: 0, internal: token }] },
        }),
        content: [{ type: "text", text: `fixture-result ${token}` }],
      }, true);
    }
    res.writeHead(400).end();
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const url = `http://127.0.0.1:${server.address().port}/mcp`;
  const previous = process.env.TRACE_LOCAL_MCP_URL;
  process.env.TRACE_LOCAL_MCP_URL = url;
  t.after(() => {
    server.close();
    if (previous === undefined) delete process.env.TRACE_LOCAL_MCP_URL;
    else process.env.TRACE_LOCAL_MCP_URL = previous;
  });
  return { endpoint: { url, token }, methods, calls, product };
}
