import { ProjectId, ThreadId } from "@t3tools/contracts";
import { describe, expect, it, vi } from "vite-plus/test";

import {
  handleDesktopAppActivationRequest,
  type DesktopAppActivationDependencies,
} from "./desktopAppActivation";

const existingProjectId = ProjectId.make("project-existing");
const createdProjectId = ProjectId.make("project-created");
const threadId = ThreadId.make("thread-1");
const request = {
  version: 1,
  requestId: "request-1",
  type: "open-workspace",
  workspaceRoot: "/workspace/project",
  platform: "linux",
} as const;

function dependencies(
  overrides: Partial<DesktopAppActivationDependencies> = {},
): DesktopAppActivationDependencies {
  return {
    getTarget: () => ({ platform: "linux" }),
    findProject: () => ({
      id: existingProjectId,
      workspaceRoot: request.workspaceRoot,
    }),
    createProject: vi.fn(async () => createdProjectId),
    waitForProject: vi.fn(async () => undefined),
    openThread: vi.fn(async () => ({ threadId })),
    ...overrides,
  };
}

describe("desktop app activation", () => {
  it("waits for a created project before it opens the thread", async () => {
    const order: string[] = [];
    const deps = dependencies({
      findProject: () => null,
      createProject: vi.fn(async () => {
        order.push("create");
        return createdProjectId;
      }),
      waitForProject: vi.fn(async () => {
        order.push("project-event");
      }),
      openThread: vi.fn(async () => {
        order.push("open-thread");
        return { threadId };
      }),
    });

    const response = await handleDesktopAppActivationRequest(request, deps);

    expect(order).toEqual(["create", "project-event", "open-thread"]);
    expect(response).toMatchObject({ ok: true, projectId: createdProjectId });
  });

  it("does not create or open anything without a verified current-server target", async () => {
    const deps = dependencies({ getTarget: () => null });
    expect(await handleDesktopAppActivationRequest(request, deps)).toMatchObject({
      ok: false,
      code: "environment-unavailable",
    });
    expect(deps.createProject).not.toHaveBeenCalled();
    expect(deps.openThread).not.toHaveBeenCalled();
  });

  it("does not open a thread when waiting for the created project fails", async () => {
    const deps = dependencies({
      findProject: () => null,
      waitForProject: vi.fn(async () => {
        throw new Error("Project stream closed");
      }),
    });
    expect(await handleDesktopAppActivationRequest(request, deps)).toMatchObject({
      ok: false,
      code: "project-create-failed",
      message: "Project stream closed",
    });
    expect(deps.createProject).toHaveBeenCalledWith(request.workspaceRoot);
    expect(deps.waitForProject).toHaveBeenCalledWith({ projectId: createdProjectId });
    expect(deps.openThread).not.toHaveBeenCalled();
  });

  it("rejects a Windows path when the bound server uses Linux", async () => {
    const response = await handleDesktopAppActivationRequest(
      { ...request, platform: "win32" },
      dependencies({ getTarget: () => ({ platform: "linux" }) }),
    );

    expect(response).toMatchObject({ ok: false, code: "platform-mismatch" });
  });
});
