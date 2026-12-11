import type { Page, Route } from "playwright";
import type { BrowserCommandContext } from "vite-plus/test/node";

const icons = {
  gemini: "https://cdn.agentclientprotocol.com/registry/v1/latest/gemini.svg",
  antigravity: "https://cdn.agentclientprotocol.com/registry/v1/latest/antigravity.svg",
} as const;
const svg =
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16"><path d="M2 2h12v12H2z"/></svg>';
const fixtures = new WeakMap<Page, AsyncDisposable>();

declare module "vite-plus/test/browser" {
  interface BrowserCommands {
    startAcpIconNetworkFixture: (icon: keyof typeof icons) => Promise<void>;
    stopAcpIconNetworkFixture: () => Promise<void>;
  }
}

export const acpIconNetworkCommands = {
  async startAcpIconNetworkFixture({ page }: BrowserCommandContext, icon: keyof typeof icons) {
    if (fixtures.has(page)) throw new Error("ACP icon network fixture already installed");
    const origin = new URL(page.url());
    if (
      origin.protocol !== "http:" ||
      !["localhost", "127.0.0.1", "[::1]"].includes(origin.hostname) ||
      !origin.port
    ) {
      throw new Error(`ACP icon fixture requires a loopback test origin: ${origin.origin}`);
    }
    const blocked: string[] = [];
    const fulfilled: string[] = [];
    const pending = new Set<Promise<void>>();
    const handle = async (route: Route) => {
      const request = route.request();
      const url = new URL(request.url());
      if (url.origin === origin.origin) return route.fallback();
      const description = `${request.method()} ${request.resourceType()} ${url.href}`;
      if (request.method() === "GET" && url.href === icons[icon]) {
        fulfilled.push(description);
        await route.fulfill({
          status: 200,
          contentType: "image/svg+xml",
          headers: { "access-control-allow-origin": origin.origin, "cache-control": "no-store" },
          body: svg,
        });
        return;
      }
      blocked.push(description);
      console.error(`ACP icon fixture blocked unexpected request: ${description}`);
      await route.abort("blockedbyclient");
    };
    const handler = (route: Route) => {
      const task = handle(route);
      pending.add(task);
      return task.finally(() => pending.delete(task));
    };
    await page.route("**/*", handler);
    fixtures.set(page, {
      async [Symbol.asyncDispose]() {
        try {
          await page.unroute("**/*", handler);
          await Promise.all(pending);
        } finally {
          fixtures.delete(page);
          console.info("ACP icon fixture", { icon, origin: origin.origin, fulfilled, blocked });
        }
        if (blocked.length) {
          throw new Error(`Unexpected ACP test network requests:\n${blocked.join("\n")}`);
        }
      },
    });
  },
  async stopAcpIconNetworkFixture({ page }: BrowserCommandContext) {
    const fixture = fixtures.get(page);
    if (!fixture) throw new Error("ACP icon network fixture is not installed");
    await fixture[Symbol.asyncDispose]();
  },
};

export async function acpIconNetworkFixture(
  icon: keyof typeof icons,
  loadIcon: (url: string) => Promise<unknown>,
): Promise<AsyncDisposable> {
  const { commands } = await import("vite-plus/test/browser");
  await commands.startAcpIconNetworkFixture(icon);
  return {
    async [Symbol.asyncDispose]() {
      try {
        // CacheStorage can delay the component's fetch until after React unmounts.
        // Drain the native loader while routing is still installed, including on test failure.
        await loadIcon(icons[icon]);
      } finally {
        await commands.stopAcpIconNetworkFixture();
      }
    },
  };
}
