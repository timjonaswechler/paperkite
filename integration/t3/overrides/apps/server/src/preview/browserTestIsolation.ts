// @effect-diagnostics nodeBuiltinImport:off -- Owns Playwright test processes and their temporary environment before provider imports.
import * as NodeFS from "node:fs";
import * as NodeOS from "node:os";
import * as NodePath from "node:path";
import { chromium, type Browser, type BrowserContext } from "playwright-core";
import { afterAll, afterEach } from "vite-plus/test";

type Response = { readonly body: string; readonly contentType: string };
const routes = new WeakMap<BrowserContext, Map<string, Response | "listener">>();
const violations: string[] = [];
const browsers = new Set<Browser>();
const operations = new Set<Promise<unknown>>();
let directory: string | undefined;
let environment: NodeJS.ProcessEnv | undefined;

export const browserTestEnvironment = () => {
  if (environment) return environment;
  directory = NodeFS.realpathSync(
    NodeFS.mkdtempSync(NodePath.join(NodeOS.tmpdir(), "paperkite-browser-")),
  );
  for (const name of [
    "home",
    "tmp",
    "config",
    "cache",
    "data",
    "profile",
    "codex",
    "claude",
    "runtime",
  ])
    NodeFS.mkdirSync(NodePath.join(directory, name));
  environment = {
    PATH: process.env.PATH,
    HOME: NodePath.join(directory, "home"),
    USERPROFILE: NodePath.join(directory, "profile"),
    TMPDIR: NodePath.join(directory, "tmp"),
    TMP: NodePath.join(directory, "tmp"),
    TEMP: NodePath.join(directory, "tmp"),
    XDG_CONFIG_HOME: NodePath.join(directory, "config"),
    XDG_CACHE_HOME: NodePath.join(directory, "cache"),
    XDG_DATA_HOME: NodePath.join(directory, "data"),
    XDG_RUNTIME_DIR: NodePath.join(directory, "runtime"),
    CODEX_HOME: NodePath.join(directory, "codex"),
    CLAUDE_CONFIG_DIR: NodePath.join(directory, "claude"),
    PLAYWRIGHT_SKIP_BROWSER_DOWNLOAD: "1",
  };
  return environment;
};

export const registerBrowserRoute = (
  context: BrowserContext,
  url: string,
  response: Response | "listener",
  method = "GET",
) => {
  const registered = routes.get(context);
  if (!registered) throw new Error("Browser context was not isolated before use.");
  const parsed = new URL(url);
  if (!["http:", "https:"].includes(parsed.protocol) || parsed.username || parsed.password)
    throw new Error("Only exact synthetic HTTP routes are admitted.");
  if (response === "listener" && (parsed.hostname !== "127.0.0.1" || !parsed.port))
    throw new Error("A listener route must name its exact own loopback port.");
  registered.set(`${method} ${url}`, response);
};

const track = <A>(promise: Promise<A>) => {
  operations.add(promise);
  void promise.then(
    () => operations.delete(promise),
    () => operations.delete(promise),
  );
  return promise;
};

const isolate = async (context: BrowserContext) => {
  const registered = new Map<string, Response | "listener">();
  routes.set(context, registered);
  await context.routeWebSocket(/.*/, (socket) => {
    violations.push(`WebSocket ${socket.url()}`);
    track(socket.close());
  });
  await context.route(/.*/, (route) =>
    track(
      (async () => {
        const request = route.request();
        const key = `${request.method()} ${request.url()}`;
        const response = registered.get(key);
        if (response === "listener") return route.continue();
        if (response) return route.fulfill(response);
        violations.push(key);
        await route.abort("blockedbyclient");
      })(),
    ),
  );
  return context;
};

// Install before the SUT (or a test's cached launch reference) can acquire Playwright.
const launch = chromium.launch.bind(chromium);
chromium.launch = async (options = {}) => {
  const browser = await launch({ ...options, env: options.env ?? browserTestEnvironment() });
  browsers.add(browser);
  browser.on("disconnected", () => browsers.delete(browser));
  const newContext = browser.newContext.bind(browser);
  browser.newContext = async (contextOptions) => isolate(await newContext(contextOptions));
  return browser;
};

chromium.launchPersistentContext = async () => {
  violations.push("Unadmitted real persistent browser launch");
  throw new Error("These tests admit only isolated ephemeral browser launches.");
};

afterEach(async () => {
  await Promise.all(operations);
  if (violations.length)
    throw new Error(`Unexpected browser requests invalidate run: ${violations.join(", ")}`);
});
afterAll(async () => {
  await Promise.all([...browsers].map((browser) => browser.close()));
  await Promise.all(operations);
  if (directory) NodeFS.rmSync(directory, { recursive: true, force: true });
});
