jest.mock("node:dns/promises", () => ({ lookup: jest.fn() }));

import { lookup } from "node:dns/promises";
import { parseSiteUrl, privateHostsAllowed, reachableHost } from "./site-url";

const lookupMock = jest.mocked(lookup);

const originalNodeEnv = process.env.NODE_ENV;
const originalAllowPrivate = process.env.TRACE_RUNNER_ALLOW_PRIVATE;

function setNodeEnv(value: string | undefined) {
  Object.defineProperty(process.env, "NODE_ENV", { value, configurable: true, writable: true });
}

describe("privateHostsAllowed", () => {
  afterEach(() => {
    setNodeEnv(originalNodeEnv);
    if (originalAllowPrivate === undefined) delete process.env.TRACE_RUNNER_ALLOW_PRIVATE;
    else process.env.TRACE_RUNNER_ALLOW_PRIVATE = originalAllowPrivate;
  });

  it("allows private hosts only outside production with the explicit flag", () => {
    setNodeEnv("test");
    process.env.TRACE_RUNNER_ALLOW_PRIVATE = "1";
    expect(privateHostsAllowed()).toBe(true);
  });

  it("rejects private hosts in production even when the flag is set", () => {
    setNodeEnv("production");
    process.env.TRACE_RUNNER_ALLOW_PRIVATE = "1";
    expect(privateHostsAllowed()).toBe(false);
  });
});

describe("parseSiteUrl", () => {
  beforeEach(() => {
    setNodeEnv("test");
    delete process.env.TRACE_RUNNER_ALLOW_PRIVATE;
  });

  afterEach(() => {
    setNodeEnv(originalNodeEnv);
    if (originalAllowPrivate === undefined) delete process.env.TRACE_RUNNER_ALLOW_PRIVATE;
    else process.env.TRACE_RUNNER_ALLOW_PRIVATE = originalAllowPrivate;
  });

  it("normalizes a public https URL and drops the hash", () => {
    expect(parseSiteUrl("  https://docs.example.com/guide#install  ")).toBe("https://docs.example.com/guide");
  });

  it("accepts a public http URL", () => {
    expect(parseSiteUrl("http://example.com/app")).toBe("http://example.com/app");
  });

  it.each([
    ["a non-string", 12],
    ["an empty string", ""],
    ["a URL longer than 2048 characters", `https://example.com/${"a".repeat(2048)}`],
    ["a non-http protocol", "ftp://example.com"],
    ["embedded credentials", "https://user:pass@example.com"],
    ["localhost", "https://localhost"],
    ["loopback IPv4", "https://127.0.0.1"],
    ["a private IPv4 address", "https://10.0.0.8"],
    ["link-local metadata", "https://169.254.169.254"],
    ["loopback IPv6", "https://[::1]"],
  ])("rejects %s", (_label, input) => {
    expect(parseSiteUrl(input)).toBeNull();
  });

  it("allows localhost when private hosts are explicitly enabled", () => {
    process.env.TRACE_RUNNER_ALLOW_PRIVATE = "1";
    expect(parseSiteUrl("http://localhost:3000/app")).toBe("http://localhost:3000/app");
  });
});

describe("reachableHost", () => {
  beforeEach(() => {
    setNodeEnv("test");
    delete process.env.TRACE_RUNNER_ALLOW_PRIVATE;
    lookupMock.mockReset();
  });

  afterEach(() => {
    setNodeEnv(originalNodeEnv);
    if (originalAllowPrivate === undefined) delete process.env.TRACE_RUNNER_ALLOW_PRIVATE;
    else process.env.TRACE_RUNNER_ALLOW_PRIVATE = originalAllowPrivate;
  });

  it("accepts a public IP without a DNS lookup", async () => {
    await expect(reachableHost("8.8.8.8")).resolves.toBe(true);
    expect(lookupMock).not.toHaveBeenCalled();
  });

  it("rejects a private IP without a DNS lookup", async () => {
    await expect(reachableHost("192.168.1.20")).resolves.toBe(false);
    expect(lookupMock).not.toHaveBeenCalled();
  });

  it("accepts a hostname that resolves only to public addresses", async () => {
    lookupMock.mockResolvedValue([{ address: "1.1.1.1", family: 4 }] as never);
    await expect(reachableHost("public.example.test")).resolves.toBe(true);
    expect(lookupMock).toHaveBeenCalledWith("public.example.test", { all: true, verbatim: true });
  });

  it("reuses a cached hostname lookup", async () => {
    lookupMock.mockResolvedValue([{ address: "1.1.1.1", family: 4 }] as never);
    await expect(reachableHost("cached.example.test")).resolves.toBe(true);
    await expect(reachableHost("cached.example.test")).resolves.toBe(true);
    expect(lookupMock).toHaveBeenCalledTimes(1);
  });

  it("rejects a hostname that resolves to a private address", async () => {
    lookupMock.mockResolvedValue([
      { address: "1.1.1.1", family: 4 },
      { address: "10.0.0.4", family: 4 },
    ] as never);
    await expect(reachableHost("mixed.example.test")).resolves.toBe(false);
  });

  it("rejects a hostname when DNS lookup fails", async () => {
    lookupMock.mockRejectedValue(new Error("ENOTFOUND"));
    await expect(reachableHost("missing.example.test")).resolves.toBe(false);
  });

  it("skips the public-address check when private hosts are allowed", async () => {
    process.env.TRACE_RUNNER_ALLOW_PRIVATE = "1";
    await expect(reachableHost("localhost")).resolves.toBe(true);
    expect(lookupMock).not.toHaveBeenCalled();
  });
});
