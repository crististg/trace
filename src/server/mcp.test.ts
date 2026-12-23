import { parseEndpoint, parseSelection, publicAddress } from "./mcp";

const originalNodeEnv = process.env.NODE_ENV;
const originalLocalMcp = process.env.TRACE_LOCAL_MCP_URL;
const fingerprint = "a".repeat(64);

function setNodeEnv(value: string | undefined) {
  Object.defineProperty(process.env, "NODE_ENV", { value, configurable: true, writable: true });
}

describe("publicAddress", () => {
  it.each([
    ["8.8.8.8", true],
    ["1.1.1.1", true],
    ["2001:4860:4860::8888", true],
    ["127.0.0.1", false],
    ["10.1.2.3", false],
    ["192.168.0.10", false],
    ["169.254.169.254", false],
    ["::1", false],
    ["fc00::1", false],
  ] as const)("treats %s as public=%s", (address, expected) => {
    expect(publicAddress(address)).toBe(expected);
  });
});

describe("parseEndpoint", () => {
  beforeEach(() => {
    setNodeEnv("test");
    delete process.env.TRACE_LOCAL_MCP_URL;
  });

  afterEach(() => {
    setNodeEnv(originalNodeEnv);
    if (originalLocalMcp === undefined) delete process.env.TRACE_LOCAL_MCP_URL;
    else process.env.TRACE_LOCAL_MCP_URL = originalLocalMcp;
  });

  it("accepts a public https MCP URL and trims the token", () => {
    const endpoint = parseEndpoint({ url: "https://mcp.example.com/rpc", token: "  secret-token  " });
    expect(endpoint?.url.href).toBe("https://mcp.example.com/rpc");
    expect(endpoint?.token).toBe("secret-token");
  });

  it.each([
    ["a missing object", null],
    ["an http URL", { url: "http://mcp.example.com/rpc" }],
    ["embedded credentials", { url: "https://user:pass@mcp.example.com/rpc" }],
    ["a hash fragment", { url: "https://mcp.example.com/rpc#tools" }],
    ["a private IP", { url: "https://127.0.0.1/rpc" }],
    ["a token with a space", { url: "https://mcp.example.com/rpc", token: "bad token" }],
    ["a non-ascii token", { url: "https://mcp.example.com/rpc", token: "tokén" }],
  ])("rejects %s", (_label, input) => {
    expect(parseEndpoint(input)).toBeNull();
  });

  it("allows the exact local fixture URL outside production", () => {
    process.env.TRACE_LOCAL_MCP_URL = "http://127.0.0.1:3333/mcp";
    const endpoint = parseEndpoint({ url: "http://127.0.0.1:3333/mcp", token: "" });
    expect(endpoint?.url.href).toBe("http://127.0.0.1:3333/mcp");
  });

  it("rejects the local fixture URL in production", () => {
    setNodeEnv("production");
    process.env.TRACE_LOCAL_MCP_URL = "http://127.0.0.1:3333/mcp";
    expect(parseEndpoint({ url: "http://127.0.0.1:3333/mcp" })).toBeNull();
  });
});

describe("parseSelection", () => {
  it("accepts unique tool fingerprints on a valid endpoint", () => {
    const selection = parseSelection({
      url: "https://mcp.example.com/rpc",
      token: "secret",
      tools: [fingerprint, "b".repeat(64)],
    });
    expect(selection?.tools).toEqual(new Set([fingerprint, "b".repeat(64)]));
  });

  it.each([
    ["no tools", { url: "https://mcp.example.com/rpc", tools: [] }],
    ["a duplicate fingerprint", { url: "https://mcp.example.com/rpc", tools: [fingerprint, fingerprint] }],
    ["a short fingerprint", { url: "https://mcp.example.com/rpc", tools: ["abc"] }],
    ["too many tools", {
      url: "https://mcp.example.com/rpc",
      tools: Array.from({ length: 17 }, (_, index) => index.toString(16).padStart(64, "0")),
    }],
  ])("rejects %s", (_label, input) => {
    expect(parseSelection(input)).toBeNull();
  });
});
