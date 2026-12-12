import { describe, expect, it } from "vite-plus/test";
import { EnvironmentId, ProjectId, ThreadId } from "@t3tools/contracts";
import { planProjectRemoval } from "@t3tools/client-runtime/state/projects";

import { singleServerSettingsGroups } from "./singleServerSettingsScope";
import { resolveSettingsScope } from "./settingsScope";
import type { Project } from "../../types";
import {
  projectGroupTitleNeedsUpdate,
  defaultProjectIcon,
  hasDefaultProjectIcon,
} from "./ProjectSettingsPanel.logic";

const customIcon = { kind: "lucide", name: "cloud", color: "red" } as const;
function makeProject(id: string, overrides: Partial<Project> = {}): Project {
  return {
    id: ProjectId.make(id),
    title: "Folder",
    workspaceRoot: "/same/folder",
    defaultModelSelection: null,
    faviconPath: null,
    projectIcon: null,
    scripts: [],
    createdAt: "2026-07-01T00:00:00.000Z",
    updatedAt: "2026-07-01T00:00:00.000Z",
    ...overrides,
  };
}

describe("singular project settings identity", () => {
  it("keeps each project's preview and edit identity even when another same-folder entry was registered first", () => {
    const selected = makeProject("selected", {
      title: "Selected",
      faviconPath: "selected.svg",
      projectIcon: customIcon,
    });
    const sibling = makeProject("sibling", { title: "Sibling", faviconPath: "sibling.svg" });
    const groups = singleServerSettingsGroups([sibling, selected]);
    expect(groups).toHaveLength(2);
    const scope = resolveSettingsScope({ project: selected.id }, groups);
    expect(scope).toMatchObject({ kind: "project", project: selected });
    expect(groups.find((group) => group.id === sibling.id)).toMatchObject(sibling);
  });

  it.each(["raw:project", "other-project"])("uses the complete selected project ID %s", (id) => {
    const first = makeProject("first", { projectIcon: customIcon });
    const selected = makeProject(id, { title: "Selected", faviconPath: "selected.svg" });
    const groups = singleServerSettingsGroups([first, selected]);
    const scope = resolveSettingsScope({ project: selected.id }, groups);
    expect(scope).toMatchObject({ kind: "project", project: selected, label: "Selected" });
    expect(groups.find((group) => group.id === first.id)).toMatchObject(first);
  });
});
describe("project removal confirmation", () => {
  const local = {
    id: ProjectId.make("shared-id"),
    environmentId: EnvironmentId.make("local"),
    title: "Repo",
    workspaceRoot: "/work/repo",
    environmentLabel: "Local",
  };
  const remote = {
    ...local,
    environmentId: EnvironmentId.make("remote"),
    environmentLabel: "Remote",
  };

  const parentId = ThreadId.make("parent");
  const listed = { rootThreadId: parentId, parentThreadId: null, relationshipToParent: null };
  const child = { rootThreadId: parentId, parentThreadId: parentId };

  it("limits a checkout's thread count to its listed threads in that environment and project", () => {
    const plan = planProjectRemoval({
      members: [local],
      groupMemberCount: 2,
      hasOtherMembers: false,
      displayName: "Repo",
      threads: [
        { environmentId: local.environmentId, projectId: local.id, lineage: listed },
        {
          environmentId: local.environmentId,
          projectId: local.id,
          lineage: { ...child, relationshipToParent: "subagent" },
        },
        {
          environmentId: local.environmentId,
          projectId: local.id,
          lineage: { ...child, relationshipToParent: "fork", sideChat: true },
        },
        { environmentId: remote.environmentId, projectId: remote.id, lineage: listed },
      ],
    });
    expect(plan.projectThreads).toHaveLength(3);
    expect(plan.confirmationMessage).toBe(
      'Remove checkout "Repo" and delete its 1 thread?\nPath: /work/repo\nEnvironment: Local\nThose threads and any archived threads are deleted from Paperkite. Provider sessions are kept.\nOther entries in this grouped project are unaffected.\nThis action cannot be undone.',
    );
  });

  it("keeps an environment-filtered group scoped to its selected checkout", () => {
    const plan = planProjectRemoval({
      members: [remote],
      groupMemberCount: 1,
      hasOtherMembers: true,
      displayName: "Repo",
      threads: [],
    });
    expect(plan.targetKind).toBe("checkout");
    expect(plan.confirmationMessage).toContain("Environment: Remote");
    expect(plan.confirmationMessage).toContain(
      "Other entries in this grouped project are unaffected.",
    );
    expect(plan.confirmationMessage).toContain(
      "Any archived threads are deleted from Paperkite. Provider sessions are kept.",
    );
  });

  // regression: #21409 project-wide removal must count every checkout's threads and keep files
  it("states the full group count and preserves files when removing a project everywhere", () => {
    const plan = planProjectRemoval({
      members: [local, remote],
      groupMemberCount: 2,
      hasOtherMembers: false,
      displayName: "Repo",
      threads: [],
    });
    expect(plan.targetKind).toBe("project");
    expect(plan.confirmationMessage).toContain("This removes 2 grouped project entries.");
    expect(plan.confirmationMessage).toContain(
      "This removes only the project entries, not the files on disk.",
    );
  });
});

describe("projectGroupTitleNeedsUpdate", () => {
  const folderTitle = { title: "repo" };
  const renamed = { title: "repo", hasCustomTitle: true };

  // regression: #15049 renaming to the default folder title was never saved
  it("saves a title that matches the folder default so the rename is recorded", () => {
    expect(projectGroupTitleNeedsUpdate([folderTitle, folderTitle], "repo", true)).toBe(true);
  });

  it("skips untouched fields and renames every member already carries", () => {
    expect(projectGroupTitleNeedsUpdate([folderTitle, { title: "other" }], "repo", false)).toBe(
      false,
    );
    expect(projectGroupTitleNeedsUpdate([renamed, renamed], "repo", true)).toBe(false);
  });
});

describe("project default icons", () => {
  it("distinguishes the scratch icon from ordinary folder defaults", () => {
    const scratch = makeProject("scratch", { isScratch: true });
    const normal = makeProject("folder");
    expect(defaultProjectIcon(scratch)).toEqual({
      faviconPath: null,
      projectIcon: { kind: "lucide", name: "message-square-dashed", color: "gray" },
    });
    expect(defaultProjectIcon(normal)).toEqual({ faviconPath: null, projectIcon: null });
    expect(hasDefaultProjectIcon({ ...scratch, ...defaultProjectIcon(scratch) })).toBe(true);
    expect(hasDefaultProjectIcon(normal)).toBe(true);
    expect(hasDefaultProjectIcon({ ...normal, projectIcon: customIcon })).toBe(false);
    expect(
      hasDefaultProjectIcon({
        ...scratch,
        faviconPath: "custom.svg",
        projectIcon: defaultProjectIcon(scratch).projectIcon,
      }),
    ).toBe(false);
  });
});
