import { describe, expect, it, vi } from "vite-plus/test";
import {
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
} from "@tanstack/react-router";
import {
  DEFAULT_SERVER_SETTINGS,
  ProjectId,
  ThreadId,
  type T3ProjectFile,
} from "@t3tools/contracts/single-server";
import { Atom } from "effect/reactivity";
import type { Project } from "../types";
import { DraftId, useComposerDraftStore } from "../composerDraftStore";

const state = vi.hoisted(() => ({
  connected: true,
  file: Promise.resolve<T3ProjectFile | null>(null),
  readFile: vi.fn(),
}));
vi.mock("../state/environments", () => ({
  readServer: () => ({ connection: { phase: state.connected ? "connected" : "available" } }),
}));
vi.mock("../state/entities", () => ({
  readProjects: () => [project],
  readThreadShell: () => null,
  readThreadShells: () => [],
  useProjects: () => [],
  useQuietThreadShell: () => null,
}));
vi.mock("../state/server", async () => {
  const { Atom } = await import("effect/reactivity");
  const { DEFAULT_SERVER_SETTINGS } = await import("@t3tools/contracts/single-server");
  return {
    serverConfigAtom: Atom.make({
      settings: { ...DEFAULT_SERVER_SETTINGS, defaultThreadEnvMode: null },
      providers: [],
    }),
  };
});
vi.mock("../state/projects", () => ({ defaultProjectFallbackReadyAtom: () => Atom.make(true) }));
vi.mock("../state/olderSettledShelf", () => ({ readUnloadedThreadCount: () => 0 }));
vi.mock("../components/Sidebar.logic", () => ({
  orderItemsByPreferredIds: ({ items }: { items: unknown[] }) => items,
}));
vi.mock("../providerInstances", () => ({
  resolveProjectDefaultProviderModelSelection: () => null,
}));
vi.mock("../lib/t3ProjectFileDefaults", () => ({
  readT3ProjectFile: (path: string) => {
    state.readFile(path);
    return state.file;
  },
  peekT3ProjectFile: () => undefined,
}));
vi.mock("../lib/utils", () => ({
  newDraftId: () => DraftId.make("draft-new"),
  newThreadId: () => ThreadId.make("thread-new"),
}));
vi.mock("./useThreadRouteTarget", () => ({ useThreadRouteTarget: () => null }));
vi.mock("./useLocalStorage", () => ({
  getLocalStorageItem: () => null,
  useLocalStorage: () => [null],
}));

import {
  createNewThreadHandler,
  readPendingWorkspaceDefault,
  resolveDefaultProjectRef,
} from "./useHandleNewThread";

const project: Project = {
  id: ProjectId.make("project"),
  title: "Project",
  workspaceRoot: "/workspace/project",
  defaultModelSelection: null,
  scripts: [],
  createdAt: "2026-01-01T00:00:00.000Z",
  updatedAt: "2026-01-01T00:00:00.000Z",
};
const ref = { projectId: project.id };
async function setup(reusable: boolean) {
  state.connected = true;
  state.readFile.mockClear();
  const file = Promise.withResolvers<T3ProjectFile | null>();
  state.file = file.promise;
  useComposerDraftStore.setState(useComposerDraftStore.getInitialState(), true);
  if (reusable)
    useComposerDraftStore
      .getState()
      .setLogicalProjectDraftThreadId("project", ref, DraftId.make("draft-existing"), {
        threadId: ThreadId.make("thread-existing"),
      });
  const root = createRootRoute();
  const draft = createRoute({ getParentRoute: () => root, path: "draft/$draftId" });
  const router = createRouter({
    routeTree: root.addChildren([draft]),
    history: createMemoryHistory({ initialEntries: ["/"] }),
  });
  await router.load();
  return {
    router,
    open: createNewThreadHandler(router),
    file,
    async [Symbol.asyncDispose]() {
      file.resolve(null);
      await file.promise;
      useComposerDraftStore.setState(useComposerDraftStore.getInitialState(), true);
    },
  };
}

describe.each([false, true])("new thread with reusable draft = %s", (reusable) => {
  it("opens before the local project file is read and settles without Git workspace state", async () => {
    await using t = await setup(reusable);
    const opened = await t.open(ref);
    expect(opened).toEqual({
      draftId: reusable ? "draft-existing" : "draft-new",
      threadId: reusable ? "thread-existing" : "thread-new",
    });
    expect(t.router.state.location.pathname).toBe(`/draft/${opened!.draftId}`);
    expect(state.readFile).toHaveBeenCalledExactlyOnceWith("/workspace/project");
    const pending = readPendingWorkspaceDefault(opened!.draftId);
    expect(pending).not.toBeNull();
    t.file.resolve({ defaultThreadEnvMode: "local" });
    await pending;
    expect(readPendingWorkspaceDefault(opened!.draftId)).toBeNull();
    expect(useComposerDraftStore.getState().getDraftSession(opened!.draftId)).toMatchObject({
      projectId: "project",
      threadId: opened!.threadId,
      envMode: "local",
      branch: null,
      worktreePath: null,
      startFromOrigin: false,
      runtimeMode: DEFAULT_SERVER_SETTINGS.defaultRuntimeMode,
    });
  });
  it("sets the prompt before the draft shows", async () => {
    await using t = await setup(reusable);
    using prompt = vi.spyOn(useComposerDraftStore.getState(), "setPrompt");
    using navigation = vi.spyOn(t.router, "navigate");
    const opened = await t.open(ref, { prompt: "Read the playbook. " });
    expect(prompt).toHaveBeenCalledWith(opened!.draftId, "Read the playbook. ");
    expect(prompt.mock.invocationCallOrder[0]).toBeLessThan(
      navigation.mock.invocationCallOrder[0]!,
    );
    expect(useComposerDraftStore.getState().getComposerDraft(opened!.draftId)?.prompt).toBe(
      "Read the playbook. ",
    );
    t.file.resolve(null);
    await readPendingWorkspaceDefault(opened!.draftId);
  });
});

it("seeds the empty draft that is already open without navigating or changing its owner", async () => {
  await using t = await setup(true);
  await t.router.navigate({ to: "/draft/$draftId", params: { draftId: "draft-existing" } });
  using navigation = vi.spyOn(t.router, "navigate");
  const opened = await t.open(ref, { prompt: "Read the playbook. " });
  expect(opened).toEqual({ draftId: "draft-existing", threadId: "thread-existing" });
  expect(
    useComposerDraftStore.getState().getComposerDraft(DraftId.make("draft-existing"))?.prompt,
  ).toBe("Read the playbook. ");
  expect(navigation).not.toHaveBeenCalled();
  expect(state.readFile).not.toHaveBeenCalled();
});

it("opens a local draft while disconnected without waiting for a project file", async () => {
  await using t = await setup(false);
  state.connected = false;
  expect(await t.open(ref)).toEqual({ draftId: "draft-new", threadId: "thread-new" });
  expect(t.router.state.location.pathname).toBe("/draft/draft-new");
  expect(state.readFile).not.toHaveBeenCalled();
});

it("prefers the last used project and falls back only to a live, available project", () => {
  const projects = [
    project,
    {
      ...project,
      id: ProjectId.make("last-used"),
      title: "Last used",
      workspaceRoot: "/workspace/last-used",
    },
  ];
  expect(resolveDefaultProjectRef(projects, [], "last-used")).toEqual({ projectId: "last-used" });
  expect(resolveDefaultProjectRef(projects.slice(0, 1), [], "last-used", false)).toBeNull();
  expect(resolveDefaultProjectRef(projects.slice(0, 1), [], "last-used")).toEqual({
    projectId: "project",
  });
  expect(
    resolveDefaultProjectRef(
      [projects[0]!, { ...projects[1]!, archivedAt: "2026-11-09T00:00:00.000Z" }],
      [],
      "last-used",
    ),
  ).toEqual({ projectId: "project" });
});
