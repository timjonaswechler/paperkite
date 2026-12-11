import {
  CONFIGURED_LOCAL_SERVER_URLS_MAX_ITEMS,
  PREVIEW_URL_MAX_LENGTH,
  ThreadId,
  type DiscoveredLocalServer,
} from "@t3tools/contracts";
import { describe, expect, it, vi } from "vite-plus/test";

import {
  boundConfiguredLocalServerUrls,
  useDiscoveredPortsState,
  useThreadDiscoveredPorts,
} from "./portDiscoveryState";

const query = vi.hoisted(() => ({
  discovered: vi.fn((input: unknown) => input),
  data: null as { servers: readonly DiscoveredLocalServer[]; configuredUrlProbing: boolean } | null,
}));
vi.mock("./state/preview", () => ({ preview: { discoveredServers: query.discovered } }));
vi.mock("./state/query", () => ({
  useServerQuery: (atom: unknown) => ({ data: atom === null ? null : query.data }),
}));

describe("boundConfiguredLocalServerUrls", () => {
  it("keeps subscription payloads within the discovery RPC bounds", () => {
    const urls = Array.from(
      { length: CONFIGURED_LOCAL_SERVER_URLS_MAX_ITEMS + 1 },
      (_, index) => `http://localhost:${3_000 + index}`,
    );
    urls.unshift(
      "https://example.com",
      "not a URL",
      `http://localhost/${"a".repeat(PREVIEW_URL_MAX_LENGTH)}`,
    );

    const bounded = boundConfiguredLocalServerUrls(urls);

    expect(bounded).toHaveLength(CONFIGURED_LOCAL_SERVER_URLS_MAX_ITEMS);
    expect(bounded.every((url) => url.startsWith("http://localhost:"))).toBe(true);
  });

  it("does not let fragment-only variants crowd out another server", () => {
    const fragments = Array.from(
      { length: CONFIGURED_LOCAL_SERVER_URLS_MAX_ITEMS },
      (_, index) => `http://localhost:3000/docs#section-${index}`,
    );

    expect(boundConfiguredLocalServerUrls([...fragments, "http://localhost:4000/app"])).toEqual([
      "http://localhost:3000/docs#section-0",
      "http://localhost:4000/app",
    ]);
  });
});

it("subscribes to the current server directly and filters ownership by actual thread IDs", () => {
  const target = ThreadId.make("ports-target");
  const other = ThreadId.make("ports-other");
  const base = {
    host: "localhost",
    url: "http://localhost:3000",
    processName: "node",
    pid: 7,
    terminal: null,
  };
  const terminal = { ...base, port: 3000, terminal: { threadId: target, terminalId: "terminal" } };
  const agent = { ...base, port: 3001, agent: { threadId: target } };
  const unowned = { ...base, port: 3002, agent: { threadId: other } };
  query.data = { servers: [terminal, agent, unowned], configuredUrlProbing: true };
  query.discovered.mockClear();
  expect(useThreadDiscoveredPorts({ threadId: target })).toEqual([terminal, agent]);
  expect(query.discovered).toHaveBeenCalledExactlyOnceWith({});
  query.discovered.mockClear();
  expect(useThreadDiscoveredPorts({ threadId: null })).toEqual([]);
  expect(query.discovered).not.toHaveBeenCalled();
  expect(useDiscoveredPortsState(["http://localhost:3000", "https://external.example"])).toEqual({
    servers: [terminal, agent, unowned],
    configuredUrlProbing: true,
  });
  expect(query.discovered).toHaveBeenCalledExactlyOnceWith({
    configuredUrls: ["http://localhost:3000/"],
  });
  query.data = null;
});
