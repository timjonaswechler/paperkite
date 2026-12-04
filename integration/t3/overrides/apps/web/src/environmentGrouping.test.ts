import { ProjectId, ProviderInstanceId } from "@t3tools/contracts";
import { describe, expect, it } from "vite-plus/test";
import {
  buildSidebarProjectSnapshots,
  buildSidebarProjectPickerEntries,
  getSidebarProjectSettingsKey,
  resolveSidebarProjectScopeKey,
} from "./sidebarProjectGrouping";
import type { Project } from "./types";

function project(id: string, overrides: Partial<Project> = {}): Project {
  return {
    id: ProjectId.make(id),
    title: id,
    workspaceRoot: "/same/folder",
    repositoryIdentity: null,
    defaultModelSelection: { instanceId: ProviderInstanceId.make("codex"), model: "test" },
    createdAt: "2026-01-01T00:00:00Z",
    updatedAt: "2026-01-01T00:00:00Z",
    scripts: [],
    ...overrides,
  };
}

describe("single-server sidebar grouping", () => {
  it("keeps independently registered folders separate even when their paths match", () => {
    const projects = [project("one"), project("two")];
    const groups = buildSidebarProjectSnapshots({ projects });
    expect(groups.map((group) => group.projectKey)).toEqual(["one", "two"]);
    expect(groups.map((group) => group.memberProjectRefs)).toEqual([
      [{ projectId: "one" }],
      [{ projectId: "two" }],
    ]);
    expect(groups[0]?.displayName).toBe("one");
  });

  it("groups scratch only on request, preserving each real settings target and preferred picker member", () => {
    const projects = [
      project("archived", { isScratch: true, archivedAt: "2026-01-02T00:00:00Z" }),
      project("active", { isScratch: true, pinnedAt: "2026-01-03T00:00:00Z" }),
      project("folder"),
    ];
    const groups = buildSidebarProjectSnapshots({
      projects,
      groupScratchProjects: true,
    });
    const scratch = groups[0]!;
    expect(scratch).toMatchObject({
      projectKey: "active",
      groupedProjectCount: 2,
      pinned: true,
      archived: false,
    });
    expect(scratch.memberProjectRefs).toEqual([{ projectId: "archived" }, { projectId: "active" }]);
    expect(getSidebarProjectSettingsKey(scratch, { projectId: projects[0]!.id })).toBe("archived");
    expect(resolveSidebarProjectScopeKey({ groups, key: "archived" })).toBe("active");
    expect(
      buildSidebarProjectPickerEntries({
        groups,
        preferredProjectRef: { projectId: projects[1]!.id },
      })[0]?.targetProject.id,
    ).toBe("active");
    expect(buildSidebarProjectSnapshots({ projects })).toHaveLength(3);
  });
});
