import { PlaywrightBrowserProvider, playwright } from "vite-plus/test/browser-playwright";
import type { BrowserCommandContext } from "vite-plus/test/node";
import type { Plugin } from "vite-plus";

type Details = Readonly<Record<string, unknown>>;
type Entry = Details & { readonly sequence: number; readonly event: string };
type Report = {
  readonly reason: string;
  readonly history: ReadonlyArray<Entry>;
  readonly pending: ReadonlyArray<Details>;
};

export function diagnosticSource(id: string, root: string): string {
  const path = id
    .split(/[?#]/, 1)[0]!
    .replace(/^\/@fs/, "")
    .replaceAll("\\", "/");
  if (/^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(path) && !/^[a-zA-Z]:\//.test(path)) {
    return "[external-module]";
  }
  const base = root
    .replaceAll("\\", "/")
    .replace(/\/apps\/web\/?$/, "")
    .replace(/\/$/, "");
  if (path.startsWith(base + "/")) return path.slice(base.length + 1);
  const modules = path.indexOf("/node_modules/");
  if (modules >= 0) return path.slice(modules + 1);
  if (!path.startsWith("/") && !/^[a-zA-Z]:/.test(path)) return path;
  return "[external]/" + path.slice(path.lastIndexOf("/") + 1);
}

export function diagnosticFrame(raw: string): string {
  if (raw === "about:blank") return raw;
  if (!URL.canParse(raw, "http://vitest.invalid")) return "[invalid-frame]";
  const url = new URL(raw, "http://vitest.invalid");
  if (!["http:", "https:", "ws:", "wss:"].includes(url.protocol)) return url.protocol;
  if (url.pathname !== "/" && !url.pathname.startsWith("/__vitest")) return "[non-test-frame]";
  const query = new URLSearchParams();
  for (const key of ["sessionId", "iframeId", "rpcId"]) {
    const value = url.searchParams.get(key);
    if (value && /^[a-f0-9-]{36}$/i.test(value)) query.set(key, value);
  }
  return url.pathname + (query.size > 0 ? "?" + query.toString() : "");
}

function errorCodes(value: unknown): string[] {
  const codes: string[] = [];
  for (let depth = 0; depth < 5 && typeof value === "object" && value !== null; depth++) {
    if ("code" in value && typeof value.code === "string" && /^[A-Z0-9_]{1,80}$/.test(value.code))
      codes.push(value.code);
    value = "cause" in value ? value.cause : undefined;
  }
  return codes;
}

function isPromiseLike(value: unknown): value is PromiseLike<unknown> {
  return (
    typeof value === "object" &&
    value !== null &&
    "then" in value &&
    typeof value.then === "function"
  );
}

export function createBrowserRpcRecorder(report: (value: Report) => void, limit = 64) {
  let sequence = 0;
  const history: Entry[] = [];
  const pending = new Map<number, Details>();
  const record = (event: string, details: Details = {}) => {
    const entry = { sequence: ++sequence, event, ...details };
    history.push(entry);
    if (history.length > limit) history.shift();
    return entry.sequence;
  };
  const flush = (reason: string) =>
    report({ reason, history: [...history], pending: [...pending.values()] });
  const closed = (event: string, details: Details = {}, unexpected = false) => {
    record(event, details);
    if (unexpected || pending.size > 0) flush(event);
  };
  const resolve = (operation: () => unknown, details: Details) => {
    const id = record("mock.start", details);
    pending.set(id, details);
    const completed = (value: unknown) => {
      pending.delete(id);
      record("mock.end", details);
      return value;
    };
    const failed = (error: unknown): never => {
      pending.delete(id);
      record("mock.error", { ...details, codes: errorCodes(error) });
      flush("mock.error");
      throw error;
    };
    try {
      const value = operation();
      return isPromiseLike(value)
        ? Promise.resolve(value).then(completed, failed)
        : completed(value);
    } catch (error) {
      return failed(error);
    }
  };
  return { record, closed, resolve };
}

export function browserRpcDiagnostics() {
  const native = playwright();
  const live = new Set<ReturnType<typeof createBrowserRpcRecorder>>();
  const provider: typeof native = {
    ...native,
    providerFactory(project) {
      const instance = native.providerFactory(project);
      if (!(instance instanceof PlaywrightBrowserProvider))
        throw new Error("Unexpected native Playwright provider contract.");
      const recorder = createBrowserRpcRecorder((value) =>
        console.error("PK_WEB_RPC_DIAG " + JSON.stringify(value)),
      );
      live.add(recorder);
      const files = new Map<string, string>();
      const pages = new WeakSet<ReturnType<typeof instance.getPage>>();
      const contexts = new WeakSet<ReturnType<ReturnType<typeof instance.getPage>["context"]>>();
      let observedBrowser = false;
      let closing = false;
      const getPage = instance.getPage.bind(instance);
      instance.getPage = (sessionId) => {
        const page = getPage(sessionId);
        if (!pages.has(page)) {
          pages.add(page);
          page.on("close", () => recorder.closed("page.close", { sessionId }));
          page.on("crash", () => recorder.closed("page.crash", { sessionId }, true));
          page.on("framedetached", (frame) =>
            recorder.closed("frame.detach", { sessionId, url: diagnosticFrame(frame.url()) }),
          );
          page.on("websocket", (socket) => {
            const url = diagnosticFrame(socket.url());
            socket.on("close", () => recorder.closed("rpc.socket.close", { sessionId, url }));
          });
          page.on("framenavigated", (frame) =>
            recorder.record("frame.navigate", {
              sessionId,
              main: frame === page.mainFrame(),
              url: diagnosticFrame(frame.url()),
            }),
          );
          const context = page.context();
          if (!contexts.has(context)) {
            contexts.add(context);
            context.on("close", () => recorder.closed("context.close", { sessionId }));
          }
        }
        if (!observedBrowser && instance.browser) {
          observedBrowser = true;
          instance.browser.on("disconnected", () =>
            recorder.closed("browser.disconnected", {}, !closing),
          );
        }
        return page;
      };
      // Metadata from a closing page must not replace the native mock result or error.
      const frameUrls = (sessionId: string): string[] => {
        try {
          return (
            instance.pages
              .get(sessionId)
              ?.frames()
              .slice(0, 8)
              .map((frame) => diagnosticFrame(frame.url())) ?? []
          );
        } catch {
          return ["[unavailable]"];
        }
      };
      const register = instance.mocker.register.bind(instance.mocker);
      instance.mocker.register = (sessionId, module) => {
        if (module.type === "manual") {
          const resolve = module.resolve.bind(module);
          module.resolve = () =>
            recorder.resolve(resolve, {
              sessionId,
              file: files.get(sessionId),
              module: diagnosticSource(module.id, project.config.root),
              frames: frameUrls(sessionId),
            });
        }
        return register(sessionId, module);
      };
      const clear = instance.mocker.clear.bind(instance.mocker);
      instance.mocker.clear = (sessionId) => {
        recorder.record("mock.clear", { sessionId });
        return clear(sessionId);
      };
      const close = instance.close.bind(instance);
      instance.close = (options) => {
        closing = true;
        recorder.closed("provider.close", { keepWarm: options?.keepWarm === true });
        live.delete(recorder);
        return close(options);
      };
      const note = (sessionId: string, path: string) => {
        const file = diagnosticSource(path, project.config.root);
        files.set(sessionId, file);
        recorder.record("file.setup", { sessionId, file });
        console.error("PK_WEB_RPC_FILE " + JSON.stringify({ sessionId, file }));
      };
      fileNotes.set(instance, note);
      console.error("PK_WEB_RPC_DIAG_READY " + JSON.stringify({ historyLimit: 64 }));
      return instance;
    },
  };
  const fileNotes = new WeakMap<
    PlaywrightBrowserProvider,
    (sessionId: string, path: string) => void
  >();
  const noteFile = (context: BrowserCommandContext) => {
    if (!(context.provider instanceof PlaywrightBrowserProvider) || !context.testPath)
      throw new Error("Missing native browser diagnostic file context.");
    const note = fileNotes.get(context.provider);
    if (!note) throw new Error("Browser diagnostics provider was not initialized.");
    note(context.sessionId, context.testPath);
  };
  const plugin: Plugin = {
    name: "paperkite:browser-rpc-diagnostics",
    configureServer(server) {
      const info = server.config.logger.info.bind(server.config.logger);
      server.config.logger.info = (message, options) => {
        if (/optimized dependencies changed.*reloading|page reload/i.test(message)) {
          for (const recorder of live) recorder.closed("vite.reload", {}, true);
        }
        return info(message, options);
      };
    },
  };
  return { provider, plugin, noteFile };
}
