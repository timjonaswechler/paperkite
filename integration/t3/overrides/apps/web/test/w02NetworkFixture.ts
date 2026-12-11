import type { Page, Route } from "playwright";
import type { BrowserCommandContext } from "vite-plus/test/node";

const fixtures = new WeakMap<Page, { users: number; dispose: () => Promise<void> }>();
const licenseManifestFixtures = new WeakMap<
  Page,
  { requestCount: { value: number }; handler: (route: Route) => Promise<void> }
>();
const licenseManifest = {
  schemaVersion: 1,
  entries: [
    {
      bundles: ["web"],
      kind: "package",
      license: "MIT",
      name: "react",
      noticeText: "MIT License",
      sourceUrl: null,
      version: "19.0.0",
    },
  ],
};
const faviconDomains = new Set(["example.com", "example.org", "github.com", "linear.app"]);
const svg =
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16"><path d="M2 2h12v12H2z"/></svg>';

declare module "vite-plus/test/browser" {
  interface BrowserCommands {
    startW02NetworkFixture: () => Promise<void>;
    stopW02NetworkFixture: () => Promise<void>;
    startThirdPartyLicenseManifestFixture: () => Promise<void>;
    thirdPartyLicenseManifestRequestCount: () => Promise<number>;
    stopThirdPartyLicenseManifestFixture: () => Promise<void>;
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
  async startThirdPartyLicenseManifestFixture({ page }: BrowserCommandContext) {
    if (licenseManifestFixtures.has(page))
      throw new Error("Dispose the previous license manifest fixture before installing another");
    const pageUrl = new URL(page.url());
    if (
      pageUrl.protocol !== "http:" ||
      !["localhost", "127.0.0.1", "[::1]"].includes(pageUrl.hostname) ||
      !pageUrl.port
    ) {
      throw new Error("License manifest fixture requires a loopback test origin");
    }
    const requestCount = { value: 0 };
    const handler = async (route: Route) => {
      const request = route.request();
      const url = new URL(request.url());
      if (
        request.method() !== "GET" ||
        url.origin !== pageUrl.origin ||
        !url.pathname.endsWith("/third-party-licenses.json")
      ) {
        return route.fallback();
      }
      requestCount.value += 1;
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify(licenseManifest),
      });
    };
    await page.route("**/third-party-licenses.json", handler);
    licenseManifestFixtures.set(page, { requestCount, handler });
  },
  async thirdPartyLicenseManifestRequestCount({ page }: BrowserCommandContext) {
    const fixture = licenseManifestFixtures.get(page);
    if (!fixture) throw new Error("License manifest fixture not installed");
    return fixture.requestCount.value;
  },
  async stopThirdPartyLicenseManifestFixture({ page }: BrowserCommandContext) {
    const fixture = licenseManifestFixtures.get(page);
    if (!fixture) throw new Error("License manifest fixture not installed");
    try {
      await page.unroute("**/third-party-licenses.json", fixture.handler);
    } finally {
      licenseManifestFixtures.delete(page);
    }
  },
};
