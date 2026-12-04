import type { Page, Route } from "playwright";
import type { BrowserCommandContext } from "vite-plus/test/node";

const fixtures = new WeakMap<Page, { users: number; dispose: () => Promise<void> }>();
const faviconDomains = new Set(["example.com", "example.org", "github.com", "linear.app"]);
const svg =
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16"><path d="M2 2h12v12H2z"/></svg>';

declare module "vite-plus/test/browser" {
  interface BrowserCommands {
    startW02NetworkFixture: () => Promise<void>;
    stopW02NetworkFixture: () => Promise<void>;
  }
}

export const w02NetworkCommands = {
  async startW02NetworkFixture({ page }: BrowserCommandContext) {
    const existing = fixtures.get(page);
    if (existing) {
      existing.users += 1;
      return;
    }
    const origin = new URL(page.url());
    if (
      origin.protocol !== "http:" ||
      !["localhost", "127.0.0.1", "[::1]"].includes(origin.hostname) ||
      !origin.port
    ) {
      throw new Error("W02 fixture requires a loopback test origin");
    }
    const blocked: string[] = [];
    const pending = new Set<Promise<void>>();
    const handle = async (route: Route) => {
      const request = route.request();
      const url = new URL(request.url());
      if (url.origin === origin.origin) return route.fallback();
      if (
        request.method() === "GET" &&
        request.resourceType() === "image" &&
        url.origin === "https://www.google.com" &&
        url.pathname === "/s2/favicons" &&
        faviconDomains.has(url.searchParams.get("domain") ?? "") &&
        url.searchParams.get("sz") === "32"
      ) {
        return route.fulfill({ status: 200, contentType: "image/svg+xml", body: svg });
      }
      blocked.push(`${request.method()} ${request.resourceType()} ${url.href}`);
      await route.abort("blockedbyclient");
    };
    const handler = (route: Route) => {
      const task = handle(route);
      pending.add(task);
      return task.finally(() => pending.delete(task));
    };
    await page.route("**/*", handler);
    fixtures.set(page, {
      users: 1,
      async dispose() {
        try {
          await page.unroute("**/*", handler);
          await Promise.all(pending);
        } finally {
          fixtures.delete(page);
        }
        if (blocked.length)
          throw new Error(`Unexpected W02 network requests:\n${blocked.join("\n")}`);
      },
    });
  },
  async stopW02NetworkFixture({ page }: BrowserCommandContext) {
    const fixture = fixtures.get(page);
    if (!fixture) throw new Error("W02 network fixture not installed");
    fixture.users -= 1;
    if (fixture.users === 0) await fixture.dispose();
  },
};
