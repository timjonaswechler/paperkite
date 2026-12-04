import {
  type AssetCreateUrlResult,
  ThreadId,
  type PreviewSessionSnapshot,
} from "@t3tools/contracts/single-server";
import * as Cause from "effect/Cause";

import { AsyncResult } from "effect/reactivity";
import { beforeEach, describe, expect, it, vi } from "vite-plus/test";
import {
  applyPreviewServerSnapshot,
  readThreadPreviewState,
  resetPreviewStateForTests,
} from "~/previewStateStore";
import { hostRightPanel, selectThreadRightPanelState, useRightPanelStore } from "~/rightPanelStore";
import type { BrowserDefaults } from "./browserDefaults";
import { openFileInPreview, openUrlInPreview, type OpenPreviewMutation } from "./openFileInPreview";

const mocks = vi.hoisted(() => ({ resolveDefaults: vi.fn(), capable: true }));
vi.mock("./browserDefaults", () => ({ resolveBrowserDefaults: mocks.resolveDefaults }));
vi.mock("./previewRuntime", () => ({
  previewRuntimeFor: () => (mocks.capable ? "server" : undefined),
  isPreviewAvailableFor: () => mocks.capable,
}));
const ref = { threadId: ThreadId.make("source:thread") };
const host = { threadId: ThreadId.make("host-thread") };
const defaults: BrowserDefaults = {
  viewport: { _tag: "freeform", width: 800, height: 600 },
  profileId: "work",
  zoomFactor: 1.5,
  appearance: "dark",
  autoShowFloatingPreview: false,
  profiles: [],
};
const snapshot = (tabId: string): PreviewSessionSnapshot => ({
  threadId: ref.threadId,
  tabId,
  runtime: "server",
  navStatus: { _tag: "Success", url: "https://example.com/page", title: "Page" },
  canGoBack: false,
  canGoForward: false,
  updatedAt: "2026-09-22T12:00:00.000Z",
});
const openMutation = () =>
  vi.fn<OpenPreviewMutation<Error>>(async () => AsyncResult.success(snapshot("new")));
const fileInput = () => ({
  threadRef: ref,
  filePath: "/workspace/site/report.html",
  workspaceRoot: "/workspace/site",
  httpBaseUrl: "https://server.example/",
  createAssetUrl: vi.fn<Parameters<typeof openFileInPreview>[0]["createAssetUrl"]>(async () =>
    AsyncResult.success({
      relativeUrl: "/api/assets/signed/report.html",
      expiresAt: 1_800_000_000_000,
    }),
  ),
  openPreview: openMutation(),
});

beforeEach(() => {
  mocks.capable = true;
  mocks.resolveDefaults.mockReset().mockResolvedValue(defaults);
  resetPreviewStateForTests();
  useRightPanelStore.setState({
    byThreadKey: {},
    userActionRevisionByThreadKey: {},
    closeRevisionByThreadKey: {},
  });
});
describe("single-server preview opening", () => {
  it("passes a direct command and selects the returned tab", async () => {
    const openPreview = openMutation();
    expect(
      (await openUrlInPreview({ threadRef: ref, url: "https://example.com/page", openPreview }))
        ._tag,
    ).toBe("Success");
    expect(openPreview).toHaveBeenCalledWith({
      threadId: ref.threadId,
      url: "https://example.com/page",
      viewport: defaults.viewport,
      profileId: "work",
      runtime: "server",
      zoomFactor: 1.5,
      colorScheme: "dark",
    });
    expect(
      selectThreadRightPanelState(useRightPanelStore.getState().byThreadKey, ref).activeSurfaceId,
    ).toBe("browser:new");
    expect(readThreadPreviewState(ref).activeTabId).toBe("new");
  });
  it("captures a hosted owner before waiting for settings, even if the guest is disposed", async () => {
    let resolveDefaults: ((value: BrowserDefaults) => void) | undefined;
    mocks.resolveDefaults.mockReturnValueOnce(
      new Promise<BrowserDefaults>((resolve) => {
        resolveDefaults = resolve;
      }),
    );
    const unhost = hostRightPanel(ref, host);
    const openPreview = vi.fn<OpenPreviewMutation<Error>>(async () =>
      AsyncResult.success({ ...snapshot("new"), threadId: host.threadId }),
    );
    const opening = openUrlInPreview({
      threadRef: ref,
      url: "https://example.com/page",
      openPreview,
    });
    unhost();
    resolveDefaults?.(defaults);
    await opening;
    expect(openPreview).toHaveBeenCalledWith(expect.objectContaining({ threadId: host.threadId }));
    expect(
      selectThreadRightPanelState(useRightPanelStore.getState().byThreadKey, host).activeSurfaceId,
    ).toBe("browser:new");
    expect(
      selectThreadRightPanelState(useRightPanelStore.getState().byThreadKey, ref).surfaces,
    ).toEqual([]);
  });
  it.each([false, true])(
    "keeps a background opening from stealing user selection (user changed panel: %s)",
    async (changed) => {
      const panels = useRightPanelStore.getState();
      applyPreviewServerSnapshot(ref, snapshot("old"));
      panels.openBrowser(ref, "old");
      const openPreview = vi.fn<OpenPreviewMutation<Error>>(async () => {
        const next = snapshot("new");
        applyPreviewServerSnapshot(ref, next);
        if (changed) panels.openFile(ref, "other.ts");
        return AsyncResult.success(next);
      });
      await openUrlInPreview({
        threadRef: ref,
        url: "https://example.com/page",
        openPreview,
        background: true,
      });
      expect(
        selectThreadRightPanelState(useRightPanelStore.getState().byThreadKey, ref).activeSurfaceId,
      ).toBe(changed ? "file:other.ts" : "browser:old");
      expect(readThreadPreviewState(ref).activeTabId).toBe(changed ? "new" : "old");
      expect(readThreadPreviewState(ref).sessions.new?.tabId).toBe("new");
    },
  );
  it("leaves command and panel untouched when settings hydration fails", async () => {
    mocks.resolveDefaults.mockRejectedValueOnce(new Error("cannot read settings"));
    const openPreview = openMutation();
    expect(
      (await openUrlInPreview({ threadRef: ref, url: "https://example.com", openPreview }))._tag,
    ).toBe("Failure");
    expect(openPreview).not.toHaveBeenCalled();
    expect(
      selectThreadRightPanelState(useRightPanelStore.getState().byThreadKey, ref).surfaces,
    ).toEqual([]);
  });
});
describe("file preview security and command boundary", () => {
  it.each([
    { filePath: "/workspace/site/report.html", tag: "workspace-file" },
    { filePath: "/outside/report.pdf", tag: "media-file" },
  ])("mints the $tag resource without a scoped envelope", async ({ filePath, tag }) => {
    const input = { ...fileInput(), filePath };
    expect((await openFileInPreview(input))._tag).toBe("Success");
    expect(input.createAssetUrl).toHaveBeenCalledWith({
      resource: { _tag: tag, threadId: ref.threadId, path: filePath },
    });
    expect(input.openPreview).toHaveBeenCalledWith(
      expect.objectContaining({
        threadId: ref.threadId,
        url: "https://server.example/api/assets/signed/report.html",
      }),
    );
  });
  it("does not mint or open a file when the browser capability is absent", async () => {
    mocks.capable = false;
    const input = fileInput();
    expect((await openFileInPreview(input))._tag).toBe("Failure");
    expect(input.createAssetUrl).not.toHaveBeenCalled();
    expect(input.openPreview).not.toHaveBeenCalled();
  });
  it("preserves an asset-policy failure without attempting preview", async () => {
    const input = fileInput();
    const failure = AsyncResult.failure<AssetCreateUrlResult, Error>(
      Cause.fail(new Error("filesystem access denied")),
    );
    input.createAssetUrl.mockResolvedValueOnce(failure);
    const result = await openFileInPreview(input);
    expect(result).toMatchObject({ _tag: "Failure", cause: failure.cause });
    expect(input.openPreview).not.toHaveBeenCalled();
  });

  it("does not open a file when the provided server base URL is unusable", async () => {
    const input = { ...fileInput(), httpBaseUrl: "not a URL" };
    expect((await openFileInPreview(input))._tag).toBe("Failure");
    expect(input.openPreview).not.toHaveBeenCalled();
  });
});
