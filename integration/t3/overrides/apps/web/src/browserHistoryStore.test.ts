import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";

import { projectRef as makeProjectRef } from "@t3tools/client-runtime/single-server/references";
import {
  type BrowserProfileId,
  INCOGNITO_BROWSER_PROFILE_ID,
  type PreviewSessionSnapshot,
  ProjectId,
  ThreadId,
} from "@t3tools/contracts";

const entities = vi.hoisted(() => ({ shellProjectId: null as string | null }));
vi.mock("~/state/entities", () => ({
  readThreadShell: () => (entities.shellProjectId ? { projectId: entities.shellProjectId } : null),
  useQuietThreadShell: () => null,
}));

function browserStorage(hostname: string) {
  const data = new Map<string, string>();
  let notify: (() => void) | undefined;
  vi.stubGlobal("indexedDB", {
    open() {
      throw new Error("IndexedDB unavailable in this fixture");
    },
  });
  vi.stubGlobal("window", {
    location: { hostname },
    localStorage: {
      getItem: (key: string) => data.get(key) ?? null,
      setItem: (key: string, value: string) => {
        data.set(key, value);
        notify?.();
      },
    },
  });
  return {
    async afterWrite(action: () => void) {
      const written = Promise.withResolvers<void>();
      notify = written.resolve;
      action();
      await written.promise;
      notify = undefined;
    },
  };
}

import { DraftId, useComposerDraftStore } from "./composerDraftStore";
import {
  BROWSER_HISTORY_MAX_PROJECTS,
  type BrowserHistoryEntry,
  mergeBrowserHistoryState,
  decodePersistedBrowserHistoryState,
  normalizeHistoryUrl,
  recordVisitForThread,
  resetBrowserHistoryForTests,
  startPreviewTitleRecording,
  upsertHistoryEntry,
  useBrowserHistoryStore,
} from "./browserHistoryStore";
import { applyPreviewServerSnapshot, resetPreviewStateForTests } from "./previewStateStore";

function entry(overrides: Partial<BrowserHistoryEntry> = {}): BrowserHistoryEntry {
  return { url: "http://localhost:3000/", lastVisitedAt: 1000, ...overrides };
}

beforeEach(() => {
  entities.shellProjectId = null;
  useComposerDraftStore.setState({ draftThreadsByThreadKey: {} });
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("normalizeHistoryUrl", () => {
  it("normalizes bare loopback hosts to http and keeps path/query", () => {
    expect(normalizeHistoryUrl("localhost:3000/admin?tab=1")).toBe(
      "http://localhost:3000/admin?tab=1",
    );
  });

  it("preserves hash routes and strips credentials", () => {
    expect(normalizeHistoryUrl("http://localhost:3000/app#/route")).toBe(
      "http://localhost:3000/app#/route",
    );
    expect(normalizeHistoryUrl("https://user:secret@example.com/")).toBe("https://example.com/");
  });

  it("rejects non-http(s), unparseable, and oversized urls", () => {
    expect(normalizeHistoryUrl("ftp://example.com")).toBeNull();
    expect(normalizeHistoryUrl("")).toBeNull();
    expect(normalizeHistoryUrl(`http://localhost/${"a".repeat(2048)}`)).toBeNull();
  });
});

describe("upsertHistoryEntry", () => {
  it("with insertOrdered, replaying an older visit for an existing entry keeps its newer timestamp", () => {
    const existing = [entry({ url: "http://a.test/", lastVisitedAt: 2000 })];
    const next = upsertHistoryEntry(existing, "http://a.test/", 1000, { insertOrdered: true });
    expect(next).toEqual([{ url: "http://a.test/", lastVisitedAt: 2000 }]);
  });
});

describe("decodePersistedBrowserHistoryState", () => {
  it("drops malformed state and invalid entries", () => {
    expect(decodePersistedBrowserHistoryState(null)).toEqual({ byProjectKey: {} });
    expect(decodePersistedBrowserHistoryState({ byProjectKey: 42 })).toEqual({ byProjectKey: {} });
    const migrated = decodePersistedBrowserHistoryState({
      byProjectKey: {
        good: [
          { url: "http://a.test/", lastVisitedAt: 100, title: "A" },
          { url: "", lastVisitedAt: 100 },
          { url: "ftp://ghost.test/", lastVisitedAt: 100 },
          { url: "http://b.test/", lastVisitedAt: Number.NaN },
          "junk",
        ],
        bad: "junk",
      },
    });
    expect(migrated.byProjectKey["good"]).toEqual([
      { url: "http://a.test/", lastVisitedAt: 100, title: "A" },
    ]);
    expect(migrated.byProjectKey["bad"]).toBeUndefined();
  });

  it("restores MRU ordering, deduplicates normalized urls, and enforces project bounds", () => {
    const byProjectKey = Object.fromEntries(
      Array.from({ length: BROWSER_HISTORY_MAX_PROJECTS + 1 }, (_, index) => [
        `project-${index}`,
        [{ url: `http://project-${index}.test/`, lastVisitedAt: index }],
      ]),
    );
    byProjectKey["project-1"] = [
      { url: "a.test/", lastVisitedAt: 1 },
      { url: "http://newer.test/", lastVisitedAt: 3 },
      { url: "https://a.test/", lastVisitedAt: 2 },
    ];

    const migrated = decodePersistedBrowserHistoryState({ byProjectKey });

    expect(Object.keys(migrated.byProjectKey)).toHaveLength(BROWSER_HISTORY_MAX_PROJECTS);
    expect(migrated.byProjectKey["project-0"]).toBeUndefined();
    expect(migrated.byProjectKey["project-1"]).toEqual([
      { url: "http://newer.test/", lastVisitedAt: 3 },
      { url: "https://a.test/", lastVisitedAt: 2 },
    ]);
  });
});

const threadRef = {
  threadId: ThreadId.make("thread-1"),
};

let settledAt = 0;

function settle(
  url: string,
  title: string,
  tabId = "tab_a",
  ref = threadRef,
  profileId?: BrowserProfileId,
): void {
  settledAt += 1;
  const snapshot: PreviewSessionSnapshot = {
    threadId: ref.threadId,
    tabId,
    navStatus: { _tag: "Success", url, title },
    canGoBack: false,
    canGoForward: false,
    updatedAt: new Date(settledAt).toISOString(),
    ...(profileId ? { profileId } : {}),
  };
  applyPreviewServerSnapshot(ref, snapshot);
}

function resetStores(): () => void {
  resetBrowserHistoryForTests();
  resetPreviewStateForTests();
  return startPreviewTitleRecording();
}

describe("useBrowserHistoryStore", () => {
  beforeEach(resetStores);

  it("titles only pages already in history when they settle", () => {
    useBrowserHistoryStore.getState().registerThreadProject(threadRef, "proj-a");
    settle("http://a.test/", "Should not create");
    expect(useBrowserHistoryStore.getState().byProjectKey).toEqual({});
    recordVisitForThread(threadRef, "http://a.test/#/settings", 1);
    settle("http://a.test/#/settings", "My App");
    expect(useBrowserHistoryStore.getState().byProjectKey["proj-a"]?.[0]?.title).toBe("My App");
  });

  it("titles a visit recorded after its page already settled", () => {
    useBrowserHistoryStore.getState().registerThreadProject(threadRef, "proj-a");
    recordVisitForThread(threadRef, "http://other.test/", 1);
    settle("http://a.test/", "My App");
    recordVisitForThread(threadRef, "http://a.test/", 2);
    expect(useBrowserHistoryStore.getState().byProjectKey["proj-a"]?.[0]).toMatchObject({
      url: "http://a.test/",
      title: "My App",
    });
  });

  it("keeps the newest title when another tab shows the same url", () => {
    useBrowserHistoryStore.getState().registerThreadProject(threadRef, "proj-a");
    recordVisitForThread(threadRef, "http://a.test/", 1);
    settle("http://a.test/", "Old", "tab_a");
    settle("http://a.test/", "Old", "tab_b");
    settle("http://a.test/", "New", "tab_a");
    expect(useBrowserHistoryStore.getState().byProjectKey["proj-a"]?.[0]?.title).toBe("New");
  });

  it("never titles history from an Incognito page, whichever settles first", () => {
    useBrowserHistoryStore.getState().registerThreadProject(threadRef, "proj-a");
    settle("http://a.test/", "Private A", "tab_incognito", threadRef, INCOGNITO_BROWSER_PROFILE_ID);
    recordVisitForThread(threadRef, "http://a.test/", 1);
    recordVisitForThread(threadRef, "http://b.test/", 2);
    settle("http://b.test/", "Private B", "tab_incognito", threadRef, INCOGNITO_BROWSER_PROFILE_ID);
    expect(
      useBrowserHistoryStore.getState().byProjectKey["proj-a"]?.map((entry) => entry.title),
    ).toEqual([undefined, undefined]);
  });

  it("keeps another thread's newer title when an unrelated tab settles", () => {
    const otherThreadRef = { ...threadRef, threadId: ThreadId.make("thread-2") };
    const store = useBrowserHistoryStore.getState();
    store.registerThreadProject(threadRef, "proj-a");
    store.registerThreadProject(otherThreadRef, "proj-a");
    recordVisitForThread(threadRef, "http://a.test/", 1);
    settle("http://a.test/", "Old", "tab_a", threadRef);
    settle("http://a.test/", "New", "tab_a", otherThreadRef);
    settle("http://b.test/", "Unrelated", "tab_b", threadRef);
    expect(
      useBrowserHistoryStore
        .getState()
        .byProjectKey["proj-a"]?.find((e) => e.url === "http://a.test/")?.title,
    ).toBe("New");
  });

  it("keeps another thread's newer title when this thread records a different visit", () => {
    const otherThreadRef = { ...threadRef, threadId: ThreadId.make("thread-2") };
    const store = useBrowserHistoryStore.getState();
    store.registerThreadProject(threadRef, "proj-a");
    store.registerThreadProject(otherThreadRef, "proj-a");
    recordVisitForThread(threadRef, "http://a.test/", 1);
    settle("http://a.test/", "Old", "tab_a", threadRef);
    settle("http://a.test/", "New", "tab_a", otherThreadRef);
    recordVisitForThread(threadRef, "http://b.test/", 2);
    expect(
      useBrowserHistoryStore
        .getState()
        .byProjectKey["proj-a"]?.find((e) => e.url === "http://a.test/")?.title,
    ).toBe("New");
  });

  it("keeps another thread's newer title when this thread's unchanged tab is re-sent", () => {
    const otherThreadRef = { ...threadRef, threadId: ThreadId.make("thread-2") };
    const store = useBrowserHistoryStore.getState();
    store.registerThreadProject(threadRef, "proj-a");
    store.registerThreadProject(otherThreadRef, "proj-a");
    recordVisitForThread(threadRef, "http://a.test/", 1);
    settle("http://a.test/", "Old", "tab_a", threadRef);
    settle("http://a.test/", "New", "tab_a", otherThreadRef);
    // A resize or a list reconcile replaces the session without a new page load.
    settle("http://a.test/", "Old", "tab_a", threadRef);
    expect(useBrowserHistoryStore.getState().byProjectKey["proj-a"]?.[0]?.title).toBe("New");
  });

  it("keeps another thread's newer title when this thread revisits the same url", () => {
    const otherThreadRef = { ...threadRef, threadId: ThreadId.make("thread-2") };
    const store = useBrowserHistoryStore.getState();
    store.registerThreadProject(threadRef, "proj-a");
    store.registerThreadProject(otherThreadRef, "proj-a");
    recordVisitForThread(threadRef, "http://a.test/", 1);
    settle("http://a.test/", "Old", "tab_a", threadRef);
    settle("http://a.test/", "New", "tab_a", otherThreadRef);
    recordVisitForThread(threadRef, "http://a.test/", 2);
    expect(useBrowserHistoryStore.getState().byProjectKey["proj-a"]?.[0]?.title).toBe("New");
  });

  it("sets a title against a settled url that differs from the stored one only by a trailing slash", () => {
    useBrowserHistoryStore.getState().registerThreadProject(threadRef, "proj-a");
    recordVisitForThread(threadRef, "http://a.test/community", 1);
    settle("http://a.test/community/", "Community");
    expect(useBrowserHistoryStore.getState().byProjectKey["proj-a"]?.[0]).toMatchObject({
      url: "http://a.test/community",
      title: "Community",
    });

    useBrowserHistoryStore.setState({ byProjectKey: {} });
    recordVisitForThread(threadRef, "http://a.test/community/", 1);
    settle("http://a.test/community", "Community");
    expect(useBrowserHistoryStore.getState().byProjectKey["proj-a"]?.[0]).toMatchObject({
      url: "http://a.test/community/",
      title: "Community",
    });
  });

  it("matches a requested localhost URL to the actual origin host", async () => {
    useBrowserHistoryStore.getState().registerThreadProject(threadRef, "proj-a");
    recordVisitForThread(threadRef, "http://localhost:5173/app", 1);
    const browser = browserStorage("192.168.64.2");
    await browser.afterWrite(() => settle("http://192.168.64.2:5173/app", "Local App"));
    expect(useBrowserHistoryStore.getState().byProjectKey["proj-a"]?.[0]?.title).toBe("Local App");
  });

  it("deduplicates loopback aliases and the actual origin host", async () => {
    const browser = browserStorage("192.168.64.2");
    useBrowserHistoryStore.getState().registerThreadProject(threadRef, "proj-a");
    await browser.afterWrite(() => recordVisitForThread(threadRef, "http://localhost:5173/app", 1));
    await browser.afterWrite(() => recordVisitForThread(threadRef, "http://127.0.0.1:5173/app", 2));
    await browser.afterWrite(() =>
      recordVisitForThread(threadRef, "http://192.168.64.2:5173/app", 3),
    );
    expect(useBrowserHistoryStore.getState().byProjectKey["proj-a"]).toEqual([
      { url: "http://localhost:5173/app", lastVisitedAt: 3 },
    ]);
    await browser.afterWrite(() =>
      recordVisitForThread(threadRef, "http://192.168.64.2:5173/other", 4),
    );
    await browser.afterWrite(() =>
      recordVisitForThread(threadRef, "http://localhost:5173/other", 5),
    );
    expect(useBrowserHistoryStore.getState().byProjectKey["proj-a"]?.[0]).toEqual({
      url: "http://localhost:5173/other",
      lastVisitedAt: 5,
    });
  });
});

describe("thread project resolution", () => {
  beforeEach(resetStores);

  it("files a browser tab's visits and titles under the thread's project with no view registering it", () => {
    entities.shellProjectId = "project-1";

    recordVisitForThread(threadRef, "http://localhost:5173/", 1);
    settle("http://localhost:5173/", "Dev App");

    expect(useBrowserHistoryStore.getState().byProjectKey).toEqual({
      "project-1": [{ url: "http://localhost:5173/", lastVisitedAt: 1, title: "Dev App" }],
    });
    expect(useBrowserHistoryStore.getState().pendingVisitsByThreadKey).toEqual({});
  });

  it("files a draft thread's visits under the draft's project", () => {
    const projectRef = makeProjectRef(ProjectId.make("project-1"));
    useComposerDraftStore
      .getState()
      .setLogicalProjectDraftThreadId("project-1", projectRef, DraftId.make("draft-1"), {
        threadId: threadRef.threadId,
      });

    recordVisitForThread(threadRef, "http://localhost:5173/", 1);

    expect(useBrowserHistoryStore.getState().byProjectKey).toEqual({
      "project-1": [{ url: "http://localhost:5173/", lastVisitedAt: 1 }],
    });
    expect(useBrowserHistoryStore.getState().pendingVisitsByThreadKey).toEqual({});
  });

  it("uses complete raw project IDs without waiting for a project catalogue or grouping settings", () => {
    entities.shellProjectId = "a:b";
    recordVisitForThread(threadRef, "http://localhost:5173/one", 1);
    entities.shellProjectId = "b";
    recordVisitForThread(
      { threadId: ThreadId.make("thread:other") },
      "http://localhost:5173/two",
      2,
    );
    expect(useBrowserHistoryStore.getState().byProjectKey).toEqual({
      "a:b": [{ url: "http://localhost:5173/one", lastVisitedAt: 1 }],
      b: [{ url: "http://localhost:5173/two", lastVisitedAt: 2 }],
    });
  });

  it("lands visits queued before the thread's project loaded with the next visit", () => {
    recordVisitForThread(threadRef, "http://a.test/", 1);
    entities.shellProjectId = "project-1";
    recordVisitForThread(threadRef, "http://b.test/", 2);

    expect(
      useBrowserHistoryStore.getState().byProjectKey["project-1"]?.map((entry) => entry.url),
    ).toEqual(["http://b.test/", "http://a.test/"]);
  });
});

describe("pendingVisitsByThreadKey", () => {
  beforeEach(resetStores);

  it("queues a visit recorded before registration and drains it in order on registration", () => {
    recordVisitForThread(threadRef, "http://a.test/", 1);
    recordVisitForThread(threadRef, "http://b.test/", 2);
    expect(useBrowserHistoryStore.getState().byProjectKey).toEqual({});
    useBrowserHistoryStore.getState().registerThreadProject(threadRef, "proj-a");
    expect(useBrowserHistoryStore.getState().byProjectKey["proj-a"]?.map((e) => e.url)).toEqual([
      "http://b.test/",
      "http://a.test/",
    ]);
    expect(useBrowserHistoryStore.getState().byProjectKey["proj-a"]?.[0]?.lastVisitedAt).toBe(2);
    expect(useBrowserHistoryStore.getState().byProjectKey["proj-a"]?.[1]?.lastVisitedAt).toBe(1);
    expect(useBrowserHistoryStore.getState().pendingVisitsByThreadKey).toEqual({});
  });

  it("slots a replayed visit by timestamp instead of hoisting it above a newer live visit", () => {
    const otherThreadRef = {
      threadId: ThreadId.make("thread-2"),
    };
    useBrowserHistoryStore.getState().registerThreadProject(otherThreadRef, "proj-a");
    recordVisitForThread(otherThreadRef, "http://newer.test/", 2000);
    recordVisitForThread(threadRef, "http://older.test/", 1000);
    useBrowserHistoryStore.getState().registerThreadProject(threadRef, "proj-a");

    const entries = useBrowserHistoryStore.getState().byProjectKey["proj-a"];
    expect(entries?.map((e) => e.url)).toEqual(["http://newer.test/", "http://older.test/"]);
    expect(entries?.[0]?.lastVisitedAt).toBe(2000);
  });
});

describe("titles before registration", () => {
  beforeEach(resetStores);

  it("applies a settled page's title once the matching visit drains", () => {
    recordVisitForThread(threadRef, "http://a.test/", 1);
    settle("http://a.test/", "My App");
    expect(useBrowserHistoryStore.getState().byProjectKey).toEqual({});

    useBrowserHistoryStore.getState().registerThreadProject(threadRef, "proj-a");

    const entries = useBrowserHistoryStore.getState().byProjectKey["proj-a"];
    expect(entries?.[0]).toMatchObject({ url: "http://a.test/", title: "My App" });
  });

  it("keeps another thread's title when a queued visit to the same url drains", () => {
    const otherThreadRef = { ...threadRef, threadId: ThreadId.make("thread-2") };
    recordVisitForThread(threadRef, "http://a.test/", 1);
    settle("http://a.test/", "Old", "tab_a", threadRef);
    useBrowserHistoryStore.getState().registerThreadProject(otherThreadRef, "proj-a");
    recordVisitForThread(otherThreadRef, "http://a.test/", 2);
    settle("http://a.test/", "New", "tab_a", otherThreadRef);

    useBrowserHistoryStore.getState().registerThreadProject(threadRef, "proj-a");

    expect(useBrowserHistoryStore.getState().byProjectKey["proj-a"]?.[0]?.title).toBe("New");
  });
});

describe("mergeBrowserHistoryState", () => {
  it("sanitizes same-version corrupt persisted data and preserves actions", () => {
    const current = useBrowserHistoryStore.getState();
    const merged = mergeBrowserHistoryState(
      {
        byProjectKey: {
          a: [{ url: "ftp://bad.test/", lastVisitedAt: 1 }],
          b: [{ url: "http://ok.test/", lastVisitedAt: 5 }],
        },
        projectKeyByThreadKey: { good: "b", stale: "a", malformed: 42 },
      },
      current,
    );
    expect(merged.byProjectKey).toEqual({
      b: [{ url: "http://ok.test/", lastVisitedAt: 5 }],
    });
    expect(typeof merged.recordVisit).toBe("function");
    expect(merged.projectKeyByThreadKey).toEqual({ good: "b" });
    expect(merged.pendingVisitsByThreadKey).toEqual({});
  });
});
