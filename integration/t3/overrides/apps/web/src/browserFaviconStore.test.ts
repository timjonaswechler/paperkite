import {
  threadKey as threadRefKey,
  projectRef as makeProjectRef,
} from "@t3tools/client-runtime/single-server/references";
import { ProjectId, ThreadId } from "@t3tools/contracts";
import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";

const metadata = vi.hoisted(() => ({
  projectId: null as string | null,
}));

vi.mock("~/state/entities", () => ({
  useQuietThreadShell: () => null,
  readThreadShell: () => (metadata.projectId ? { projectId: metadata.projectId } : null),
}));
import { DraftId, useComposerDraftStore } from "./composerDraftStore";
import {
  lookupFavicon,
  lookupFaviconForThread,
  recordFaviconForProject,
  recordFaviconForThread,
  resetBrowserFaviconsForTests,
  resolveBrowserFaviconStorage,
  useBrowserFaviconStore,
} from "./browserFaviconStore";

const projectRef = makeProjectRef(ProjectId.make("project-1"));
const threadRef = { threadId: ThreadId.make("thread-1") };
const PNG = "data:image/png;base64,AAAA";
const favicon = (pageUrl: string, capturedAt: number, dataUrl = PNG) => ({
  pageUrl,
  capturedAt,
  dataUrl,
});

describe("browser favicon store", () => {
  beforeEach(() => {
    resetBrowserFaviconsForTests();
    metadata.projectId = null;
    useComposerDraftStore.setState({ draftThreadsByThreadKey: {} });
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("does not share localhost icons across complete raw project IDs", () => {
    const otherProjectWithColon = makeProjectRef(ProjectId.make("project-1:other"));
    const otherProject = makeProjectRef(ProjectId.make("project-2"));
    recordFaviconForProject(projectRef, favicon("http://localhost:3000/", 1), null);
    recordFaviconForProject(otherProjectWithColon, favicon("http://localhost:3000/", 2), null);
    recordFaviconForProject(otherProject, favicon("http://localhost:3000/", 3), null);
    expect(Object.keys(useBrowserFaviconStore.getState().byKey)).toEqual([
      '["project-1","http://localhost:3000"]',
      '["project-1:other","http://localhost:3000"]',
      '["project-2","http://localhost:3000"]',
    ]);
  });

  it("finds a persisted server-host icon after shell hydration without a live connection", () => {
    recordFaviconForProject(projectRef, favicon("http://192.168.64.2:3000/app", 5), "192.168.64.2");
    const byKey = useBrowserFaviconStore.getState().byKey;
    expect(lookupFavicon(byKey, null, "http://localhost:3000/app", null)).toBeNull();
    expect(lookupFavicon(byKey, projectRef, "http://localhost:3000/app", null)).toBe(PNG);
    expect(lookupFavicon(byKey, projectRef, "http://192.168.64.2:3000/app", null)).toBe(PNG);
    expect(lookupFavicon(byKey, projectRef, "http://192.168.64.3:3000/app", null)).toBeNull();
    expect(lookupFavicon(byKey, projectRef, "https://192.168.64.2:3000/app", null)).toBeNull();
    expect(lookupFavicon(byKey, projectRef, "http://192.168.64.2:3001/app", null)).toBeNull();
    expect(
      lookupFavicon(
        byKey,
        makeProjectRef(ProjectId.make("project-2")),
        "http://192.168.64.2:3000/app",
        null,
      ),
    ).toBeNull();
  });

  it("retains origins until the thread's project is known, then lands them with the next capture", () => {
    expect(recordFaviconForThread(threadRef, favicon("http://localhost:3000/", 1))).toBe(false);
    expect(recordFaviconForThread(threadRef, favicon("http://localhost:5173/", 2))).toBe(false);
    expect(
      Object.keys(Object.values(useBrowserFaviconStore.getState().pendingByThreadKey)[0] ?? {}),
    ).toHaveLength(2);

    metadata.projectId = "project-1";
    vi.stubGlobal("window", { location: { hostname: "192.168.64.2" } });
    expect(recordFaviconForThread(threadRef, favicon("http://localhost:5173/", 3))).toBe(true);
    expect(Object.keys(useBrowserFaviconStore.getState().byKey).toSorted()).toEqual([
      '["project-1","http://localhost:3000"]',
      '["project-1","http://localhost:5173"]',
    ]);
    expect(useBrowserFaviconStore.getState().pendingByThreadKey).toEqual({});
  });

  it("files a draft thread's capture under the draft's project with no view registering it", () => {
    useComposerDraftStore
      .getState()
      .setLogicalProjectDraftThreadId("project-1", projectRef, DraftId.make("draft-1"), {
        threadId: threadRef.threadId,
      });
    expect(recordFaviconForThread(threadRef, favicon("http://localhost:3000/", 1))).toBe(true);
    expect(useBrowserFaviconStore.getState().byKey).toEqual({
      '["project-1","http://localhost:3000"]': { dataUrl: PNG, capturedAt: 1 },
    });
  });

  it("persists unambiguous loopback captures without connection metadata", () => {
    metadata.projectId = "project-1";
    expect(recordFaviconForThread(threadRef, favicon("http://localhost:3000/", 1))).toBe(true);
    expect(useBrowserFaviconStore.getState().byKey).toEqual({
      '["project-1","http://localhost:3000"]': { dataUrl: PNG, capturedAt: 1 },
    });

    expect(recordFaviconForThread(threadRef, favicon("http://192.168.64.2:5173/", 2))).toBe(false);
    expect(Object.values(useBrowserFaviconStore.getState().pendingByThreadKey)[0]).toBeDefined();
  });

  it("shows a newer pending capture over the stored favicon for the same origin", () => {
    const NEWER = "data:image/png;base64,BBBB";
    metadata.projectId = "project-1";
    vi.stubGlobal("window", { location: { hostname: "192.168.64.2" } });
    expect(recordFaviconForThread(threadRef, favicon("http://192.168.64.2:5173/", 1))).toBe(true);

    metadata.projectId = null;
    expect(recordFaviconForThread(threadRef, favicon("http://192.168.64.2:5173/", 2, NEWER))).toBe(
      false,
    );
    expect(
      lookupFaviconForThread(
        useBrowserFaviconStore.getState(),
        threadRefKey(threadRef),
        projectRef,
        "http://192.168.64.2:5173/",
        "192.168.64.2",
      ),
    ).toBe(NEWER);
  });

  it("keeps the memory shadow authoritative after an asymmetric primary write failure", () => {
    vi.stubGlobal("window", {
      localStorage: {
        getItem: vi.fn(() => "stale"),
        setItem: vi.fn(() => {
          throw new Error("quota exceeded");
        }),
        removeItem: vi.fn(() => {
          throw new Error("remove blocked");
        }),
      },
    });
    const storage = resolveBrowserFaviconStorage();

    storage.setItem("key", "fresh");
    expect(storage.getItem("key")).toBe("fresh");
    storage.removeItem("key");
    expect(storage.getItem("key")).toBeNull();
  });
});
