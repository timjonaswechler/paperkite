import { expect, it, vi } from "vite-plus/test";
import {
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
} from "@tanstack/react-router";
import { ProjectId, ThreadId } from "@t3tools/contracts";

const fixture = vi.hoisted(() => ({
  storedDraft: null as {
    environmentId: string;
    threadId: string;
    draftId: string;
    promotedTo: null;
  } | null,
  writes: vi.fn(),
}));
vi.mock("../state/environments", () => ({
  readServer: () => ({ connection: { phase: "offline" } }),
}));
vi.mock("../rpc/atomRegistry", async () => {
  const { DEFAULT_SERVER_SETTINGS } = await import("@t3tools/contracts/single-server");
  return { appAtomRegistry: { get: () => ({ settings: DEFAULT_SERVER_SETTINGS, providers: [] }) } };
});
vi.mock("../state/server", () => ({ serverConfigAtom: "config" }));
vi.mock("../state/projects", () => ({ defaultProjectFallbackReadyAtom: () => null }));
vi.mock("../hooks/useThreadRouteTarget", () => ({ useThreadRouteTarget: () => null }));
vi.mock("../state/entities", () => ({
  readProjects: () => [{ id: "project", workspaceRoot: "/workspace", defaultModelSelection: null }],
  readThreadShell: () => null,
  readThreadShells: () => [],
  useProjects: () => [],
  useQuietThreadShell: () => null,
}));
vi.mock("../lib/t3ProjectFileDefaults", () => ({
  peekT3ProjectFile: () => null,
  readT3ProjectFile: async () => null,
}));
vi.mock("../state/olderSettledShelf", () => ({ readUnloadedThreadCount: () => 0 }));
vi.mock("../components/Sidebar.logic", () => ({ orderItemsByPreferredIds: () => [] }));
vi.mock("../uiStateStore", () => ({ useUiStateStore: () => [] }));
vi.mock("../hooks/useLocalStorage", () => ({
  getLocalStorageItem: () => null,
  useLocalStorage: () => [null],
}));
vi.mock("../providerInstances", () => ({
  resolveProjectDefaultProviderModelSelection: () => null,
}));
vi.mock("../lib/chatThreadActions", () => ({
  draftModelSelectionApplies: () => false,
  hasExplicitComposerModelSelection: () => false,
  resolveNewDraftStartFromOrigin: () => false,
  resolveNewThreadModelSelectionOverride: () => null,
  threadHasStarted: () => false,
}));
vi.mock("../lib/utils", () => ({ newDraftId: () => "new-draft", newThreadId: () => "new-thread" }));
vi.mock("../composerDraftStore", () => ({
  composerDraftHasUserContent: () => false,
  markPromotedDraftThreadByRef: () => fixture.writes("mark-promoted"),
  useComposerDraftStore: {
    getState: () => ({
      getComposerDraft: () => ({}),
      getDraftSessionByLogicalProjectKey: () => fixture.storedDraft,
      getDraftSession: () => null,
      getDraftThread: () => null,
      applyStickyState: () => fixture.writes("sticky"),
      setDraftThreadContext: () => fixture.writes("context"),
      setLogicalProjectDraftThreadId: (...args: unknown[]) => fixture.writes("owner", ...args),
      setModelSelection: () => fixture.writes("model"),
      setPrompt: () => fixture.writes("prompt"),
    }),
  },
}));
import { createNewThreadHandler } from "../hooks/useHandleNewThread";

async function setup() {
  fixture.storedDraft = null;
  fixture.writes.mockClear();
  const root = createRootRoute();
  const draft = createRoute({ getParentRoute: () => root, path: "draft/$draftId" });
  const router = createRouter({
    routeTree: root.addChildren([draft]),
    history: createMemoryHistory({ initialEntries: ["/"] }),
  });
  await router.load();
  return { router, open: createNewThreadHandler(router) };
}
it.each([null, "other-server"])(
  "rejects legacy routing identity (%s) before creating or retargeting a draft",
  async (environmentId) => {
    const { router, open } = await setup();
    const legacy = { environmentId, projectId: ProjectId.make("project") };
    expect(await open(legacy)).toBeNull();
    expect(fixture.writes).not.toHaveBeenCalled();
    expect(router.state.location.pathname).toBe("/");
  },
);
it("does not reuse or rewrite a foreign saved draft under a local project key", async () => {
  const { router, open } = await setup();
  const saved = {
    environmentId: "foreign",
    threadId: "historical-thread",
    draftId: "historical-draft",
    promotedTo: null,
  } as const;
  fixture.storedDraft = saved;
  expect(await open({ projectId: ProjectId.make("project") })).toBeNull();
  expect(fixture.storedDraft).toBe(saved);
  expect(fixture.writes).not.toHaveBeenCalled();
  expect(router.state.location.pathname).toBe("/");
});
it("still creates a draft owned by its ordinary local project", async () => {
  const { router, open } = await setup();
  expect(await open({ projectId: ProjectId.make("project") })).toEqual({
    draftId: "new-draft",
    threadId: ThreadId.make("new-thread"),
  });
  expect(fixture.writes).toHaveBeenCalledWith(
    "owner",
    "project",
    { projectId: "project" },
    "new-draft",
    expect.any(Object),
  );
  expect(router.state.location.pathname).toBe("/draft/new-draft");
});
