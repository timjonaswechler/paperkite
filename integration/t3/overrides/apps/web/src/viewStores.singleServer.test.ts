import { ProjectId, ThreadId, TurnItemId } from "@t3tools/contracts";
import { projectRef, threadRef } from "@t3tools/client-runtime/single-server/references";
import { afterEach, expect, it, vi } from "vite-plus/test";

const { shells } = vi.hoisted(() => ({ shells: new Map<string, { projectId: ProjectId }>() }));
vi.mock("~/state/entities", () => ({
  readThreadShell: (ref: { threadId: string }) => shells.get(ref.threadId),
  useQuietThreadShell: (ref: { threadId: string }) => shells.get(ref.threadId),
}));
vi.mock("./composerDraftStore", () => ({
  useComposerDraftStore: { getState: () => ({ getDraftSessionByRef: () => null }) },
}));

function setup() {
  vi.resetModules();
  shells.clear();
  const values = new Map([
    [
      "t3code:right-panel-state:v2",
      '{"version":16,"state":{"byThreadKey":{"old:thread":{"isOpen":true}}}}',
    ],
    ["t3code:terminal-state:v1", "old terminal state"],
    ["t3code:closed-views:v2", "old closed views"],
    ["t3code:browser-favicons:v1", "old icons"],
    [
      "paperkite:single-server:right-panel-state:v1",
      '{"version":1,"state":{"byThreadKey":{"a:b":{"isOpen":true,"surfaces":[{"id":"file:old-v1.txt","kind":"file","relativePath":"old-v1.txt"}],"activeTabId":"file:old-v1.txt"}}}}',
    ],
    ["paperkite:single-server:terminal-state:v1", "temporary v1 terminal state"],
    ["paperkite:single-server:browser-history:v1", "temporary v1 history"],
    ["paperkite:single-server:browser-favicons:v1", "temporary v1 icons"],
  ]);
  const storage = {
    getItem: vi.fn((key: string) => values.get(key) ?? null),
    setItem: vi.fn((key: string, value: string) => {
      values.set(key, value);
    }),
    removeItem: vi.fn((key: string) => {
      values.delete(key);
    }),
  };
  vi.stubGlobal("window", { localStorage: storage, location: { hostname: "paperkite.test" } });
  return { values, storage };
}

afterEach(() => vi.unstubAllGlobals());

it("uses real thread IDs for panels, closed tabs, terminals and mini players without legacy storage access", async () => {
  const { values, storage } = setup();
  const { useRightPanelStore, hostRightPanel, selectThreadRightPanelState } =
    await import("./rightPanelStore");
  const { useClosedViewStore } = await import("./closedViewStore");
  const { useTerminalUiStateStore } = await import("./terminalUiStateStore");
  const { usePreviewMiniPlayerStore, browserMiniPlayerSource } =
    await import("./previewMiniPlayerStore");
  const a = threadRef(ThreadId.make("a:b"));
  const b = threadRef(ThreadId.make("b"));
  const child = threadRef(ThreadId.make("child"));
  const panel = useRightPanelStore.getState();
  expect(panel.byThreadKey).toEqual({});
  panel.openFile(a, "report.txt", 9);
  panel.openFile(b, "report.txt", 2);
  panel.openTerminal(a, "term-one");
  panel.splitTerminal(a, "terminal:term-one", "term-two", "vertical");
  const unhost = hostRightPanel(child, a);
  panel.openFile(child, "child.txt");
  expect(Object.keys(useRightPanelStore.getState().byThreadKey).sort()).toEqual(["a:b", "b"]);
  expect(
    selectThreadRightPanelState(useRightPanelStore.getState().byThreadKey, b).surfaces,
  ).toEqual([
    {
      id: "file:report.txt",
      kind: "file",
      relativePath: "report.txt",
      revealLine: 2,
      revealRequestId: 1,
    },
  ]);
  panel.closeSurface(a, "file:report.txt");
  expect(useClosedViewStore.getState().entries[0]).toMatchObject({
    threadRef: { threadId: "a:b" },
    surface: { id: "file:report.txt" },
  });
  unhost();
  const terminal = useTerminalUiStateStore.getState();
  terminal.newTerminal(a, "shell-a");
  terminal.newTerminal(b, "shell-b");
  expect(Object.keys(useTerminalUiStateStore.getState().terminalUiStateByThreadKey).sort()).toEqual(
    ["a:b", "b"],
  );
  usePreviewMiniPlayerStore.getState().open(a, browserMiniPlayerSource("tab-a"));
  usePreviewMiniPlayerStore.getState().open(b, browserMiniPlayerSource("tab-b"));
  expect(Object.keys(usePreviewMiniPlayerStore.getState().byThreadKey).sort()).toEqual([
    "a:b",
    "b",
  ]);
  expect(values.has("paperkite:single-server-v2:right-panel-state:v1")).toBe(true);
  expect(values.has("paperkite:single-server-v2:closed-views:v1")).toBe(true);
  expect(values.has("paperkite:single-server-v2:terminal-state:v1")).toBe(true);
  expect(storage.removeItem).not.toHaveBeenCalled();
  expect(
    [...storage.getItem.mock.calls, ...storage.setItem.mock.calls].every(([key]) =>
      key.startsWith("paperkite:single-server-v2:"),
    ),
  ).toBe(true);
  expect(values.get("t3code:terminal-state:v1")).toBe("old terminal state");
  expect(values.get("paperkite:single-server:terminal-state:v1")).toBe(
    "temporary v1 terminal state",
  );
  expect(values.get("paperkite:single-server:right-panel-state:v1")).toContain("old-v1.txt");
});

it("opens only the new history database and fallback/icon namespaces without importing or retiring legacy data", async () => {
  const { values, storage } = setup();
  values.set("t3code:browser-history:v1", "old history must remain unread");
  const indexedDB = {
    open: vi.fn((_name: string, _version: number) => {
      throw new Error("IndexedDB unavailable");
    }),
  };
  vi.stubGlobal("indexedDB", indexedDB);
  vi.stubGlobal(
    "BroadcastChannel",
    class {
      close() {}
      postMessage() {}
    },
  );
  const { useBrowserHistoryStore } = await import("./browserHistoryStore");
  const { recordFaviconForProject } = await import("./browserFaviconStore");
  const written = Promise.withResolvers<void>();
  storage.setItem.mockImplementation((key, value) => {
    values.set(key, value);
    if (key === "paperkite:single-server-v2:browser-history:v1") written.resolve();
  });
  useBrowserHistoryStore.getState().recordVisit("project:one", "http://localhost:3000/report", 123);
  await written.promise;
  recordFaviconForProject(
    projectRef(ProjectId.make("project:one")),
    {
      pageUrl: "http://localhost:3000/report",
      dataUrl: "data:image/png;base64,AQID",
      capturedAt: 123,
    },
    null,
  );
  expect(
    indexedDB.open.mock.calls.every(
      ([name]) => name === "paperkite:single-server-v2:browser-history:v1",
    ),
  ).toBe(true);
  expect(values.has("paperkite:single-server-v2:browser-favicons:v1")).toBe(true);
  expect(
    JSON.parse(values.get("paperkite:single-server-v2:browser-history:v1")!).state.byProjectKey[
      "project:one"
    ][0],
  ).toEqual({ url: "http://localhost:3000/report", lastVisitedAt: 123 });
  expect(
    [...storage.getItem.mock.calls, ...storage.setItem.mock.calls].every(([key]) =>
      key.startsWith("paperkite:single-server-v2:"),
    ),
  ).toBe(true);
  expect(storage.removeItem).not.toHaveBeenCalled();
  expect(values.get("t3code:browser-history:v1")).toBe("old history must remain unread");
  expect(values.get("t3code:browser-favicons:v1")).toBe("old icons");
  expect(values.get("paperkite:single-server:browser-history:v1")).toBe("temporary v1 history");
  expect(values.get("paperkite:single-server:browser-favicons:v1")).toBe("temporary v1 icons");
});

it("isolates preview sessions and file drops by the complete raw thread ID", async () => {
  setup();
  const { applyPreviewServerSnapshot, readThreadPreviewState, beginPreviewSessionClose } =
    await import("./previewStateStore");
  const { useSidebarPendingFileDropStore } = await import("./sidebarPendingFileDropStore");
  const a = threadRef(ThreadId.make("prefix:thread"));
  const b = threadRef(ThreadId.make("thread"));
  const snapshot = {
    threadId: a.threadId,
    tabId: "same-tab",
    navStatus: { _tag: "Idle" as const },
    canGoBack: false,
    canGoForward: false,
    updatedAt: "2026-01-01T00:00:00.000Z",
  };
  applyPreviewServerSnapshot(a, snapshot);
  applyPreviewServerSnapshot(b, { ...snapshot, threadId: b.threadId });
  beginPreviewSessionClose(a, "same-tab");
  expect(readThreadPreviewState(a).sessions).toEqual({});
  expect(readThreadPreviewState(b).sessions["same-tab"]?.threadId).toBe("thread");
  const file = new File(["report"], "report.txt");
  useSidebarPendingFileDropStore.getState().queuePendingFileDrop({ threadRef: a, files: [file] });
  expect(useSidebarPendingFileDropStore.getState().consumePendingFileDrop(b)).toBeNull();
  expect(useSidebarPendingFileDropStore.getState().consumePendingFileDrop(a)).toEqual([file]);
});

it("retains hosted-thread find and replaces canvas/document selections across real thread switches", async () => {
  setup();
  const { hostRightPanel } = await import("./rightPanelStore");
  const { openThreadFindOnQuery, retainThreadFindForRoute, useThreadFindStore } =
    await import("./components/chat/threadFindStore");
  const { createChatCanvasStore } = await import("./components/chat/canvasStore");
  const { useDocumentComparisonStore } = await import("./paperkite/DocumentComparisonStore");
  const parent = threadRef(ThreadId.make("parent:thread"));
  const child = threadRef(ThreadId.make("child:thread"));
  const unhost = hostRightPanel(child, parent);
  openThreadFindOnQuery(child.threadId, { query: "retained" });
  retainThreadFindForRoute({ modalPage: false, threadRef: parent });
  expect(useThreadFindStore.getState().threadKey).toBe("child:thread");
  unhost();
  retainThreadFindForRoute({ modalPage: false, threadRef: parent });
  expect(useThreadFindStore.getState().threadKey).toBeNull();
  const canvas = createChatCanvasStore();
  canvas.getState().measureDetailsCard({ threadRef: parent, width: 280, fullContentHeight: 500 });
  canvas.getState().measureDetailsCard({ threadRef: child, width: 280, fullContentHeight: 500 });
  expect(canvas.getState().detailsCardMeasurement?.threadRef).toEqual({ threadId: "child:thread" });
  useDocumentComparisonStore.getState().select(parent, {
    threadId: parent.threadId,
    itemId: TurnItemId.make("item:parent"),
    revision: "p",
  });
  useDocumentComparisonStore.getState().select(child, {
    threadId: child.threadId,
    itemId: TurnItemId.make("item:child"),
    revision: "c",
  });
  expect(Object.keys(useDocumentComparisonStore.getState().byThreadKey).sort()).toEqual([
    "child:thread",
    "parent:thread",
  ]);
});

it("isolates browser history and favicon entries by actual project IDs, including composite-looking IDs", async () => {
  const { storage } = setup();
  vi.stubGlobal("window", undefined);
  const { recordVisitForThread, useBrowserHistoryStore } = await import("./browserHistoryStore");
  const { recordFaviconForProject, lookupFavicon, useBrowserFaviconStore } =
    await import("./browserFaviconStore");
  const a = threadRef(ThreadId.make("thread:a"));
  const b = threadRef(ThreadId.make("thread:b"));
  const projectA = projectRef(ProjectId.make("project:one"));
  const projectB = projectRef(ProjectId.make("one"));
  shells.set(a.threadId, projectA);
  shells.set(b.threadId, projectB);
  recordVisitForThread(a, "http://localhost:3000/a", 100);
  recordVisitForThread(b, "http://localhost:3000/b", 200);
  expect(Object.keys(useBrowserHistoryStore.getState().byProjectKey).sort()).toEqual([
    "one",
    "project:one",
  ]);
  expect(useBrowserHistoryStore.getState().byProjectKey["project:one"]?.[0]?.url).toBe(
    "http://localhost:3000/a",
  );
  expect(useBrowserHistoryStore.getState().projectKeyByThreadKey).toEqual({
    "thread:a": "project:one",
    "thread:b": "one",
  });
  expect(
    recordFaviconForProject(
      projectA,
      {
        pageUrl: "http://localhost:3000/a",
        dataUrl: "data:image/png;base64,AQID",
        capturedAt: 100,
      },
      null,
    ),
  ).toBe(true);
  expect(
    recordFaviconForProject(
      projectB,
      {
        pageUrl: "http://localhost:3000/b",
        dataUrl: "data:image/png;base64,BAUG",
        capturedAt: 200,
      },
      null,
    ),
  ).toBe(true);
  const favicons = useBrowserFaviconStore.getState().byKey;
  expect(Object.keys(favicons).sort()).toEqual([
    '["one","http://localhost:3000"]',
    '["project:one","http://localhost:3000"]',
  ]);
  expect(lookupFavicon(favicons, projectA, "http://localhost:3000/a", null)).toBe(
    "data:image/png;base64,AQID",
  );
  expect(lookupFavicon(favicons, projectB, "http://localhost:3000/a", null)).toBe(
    "data:image/png;base64,BAUG",
  );
  expect(storage.getItem).not.toHaveBeenCalled();
});
