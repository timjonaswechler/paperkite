import type { Project } from "@t3tools/client-runtime/single-server/state/models";
import { ProjectId } from "@t3tools/contracts/single-server";
import * as Effect from "effect/Effect";
import { AtomRegistry } from "effect/reactivity";
import { describe, expect, it, vi } from "vite-plus/test";
import { makeServerConfig } from "../../test/fakeServer";
import type { ServerPresentation } from "../state/environments";
import { projectCommands } from "../state/projects";
import { ScratchProjectNotLoadedError } from "../state/projectCommands";
import { toastManager } from "../components/ui/toast";
import { createScratchProjectActions } from "./useScratchProject";

function server(root: string | null, connected = true): ServerPresentation {
  const config = {
    ...makeServerConfig(),
    ...(root === null ? {} : { scratchWorkspaceRoot: root }),
  };
  return {
    label: "Test server",
    displayUrl: "http://localhost:12345",
    environment: config.environment,
    serverConfig: config,
    connection: {
      desired: true,
      phase: connected ? "connected" : "offline",
      stage: null,
      network: "online",
      attempt: 0,
      generation: 1,
      lastFailure: null,
      retryAt: null,
    },
  };
}
const project: Project = {
  id: ProjectId.make("scratch"),
  title: "Scratch",
  workspaceRoot: "/synthetic/scratch",
  repositoryIdentity: null,
  defaultModelSelection: null,
  scripts: [],
  createdAt: "2026-01-01T00:00:00.000Z",
  updatedAt: "2026-01-01T00:00:00.000Z",
};
function harness(root: string | null, connected = true) {
  const registry = AtomRegistry.make();
  const handleNewThread = vi.fn(async () => null);
  return {
    ...createScratchProjectActions({
      server: () => server(root, connected),
      registry,
      handleNewThread,
    }),
    handleNewThread,
    [Symbol.dispose]: () => registry.dispose(),
  };
}

describe("scratchWorkspaceRootFor", () => {
  it("uses the connected server's ordinary scratch folder", () => {
    using h = harness("/synthetic/scratch");
    expect(h.scratchWorkspaceRootFor()).toBe("/synthetic/scratch");
  });
  it.each([
    [null, true],
    ["/synthetic/scratch", false],
  ] as const)("offers no folder for root %s connected %s", (root, connected) => {
    using h = harness(root, connected);
    expect(h.scratchWorkspaceRootFor()).toBeNull();
  });
});
it("opens the returned project before starting its ID-free thread", async () => {
  using h = harness("/synthetic/scratch");
  const pending = Promise.withResolvers<Project>();
  using open = vi
    .spyOn(projectCommands.openScratch, "run")
    .mockImplementation(() => Effect.promise(() => pending.promise));
  const started = h.startScratchThread();
  expect(h.handleNewThread).not.toHaveBeenCalled();
  pending.resolve(project);
  await started;
  expect(open).toHaveBeenCalledOnce();
  expect(h.handleNewThread).toHaveBeenCalledExactlyOnceWith({ projectId: project.id });
});
it("does not start a thread after scratch creation fails or is interrupted", async () => {
  using h = harness("/synthetic/scratch");
  using toast = vi.spyOn(toastManager, "add");
  using open = vi
    .spyOn(projectCommands.openScratch, "run")
    .mockReturnValueOnce(Effect.fail(new ScratchProjectNotLoadedError({ projectId: project.id })))
    .mockReturnValueOnce(Effect.interrupt);
  await h.startScratchThread();
  expect(toast).toHaveBeenCalledOnce();
  await h.startScratchThread();
  expect(toast).toHaveBeenCalledOnce();
  expect(h.handleNewThread).not.toHaveBeenCalled();
  expect(open).toHaveBeenCalledTimes(2);
});
