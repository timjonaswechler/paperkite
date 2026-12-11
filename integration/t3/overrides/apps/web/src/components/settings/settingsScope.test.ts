import { DEFAULT_SERVER_SETTINGS, ProjectId } from "@t3tools/contracts/single-server";
import { describe, expect, it, vi } from "vite-plus/test";

import { createScopedSettingsWriter, planScopedSettingsPatch } from "./scopedSettings";
import {
  resolveSettingsScope,
  validateSettingsScopeSearch,
  type SettingsProject,
} from "./settingsScope";

function project(id: string, title = "Project"): SettingsProject {
  return {
    id: ProjectId.make(id),
    projectKey: id,
    displayName: title,
    title,
    workspaceRoot: "/same/folder",
    defaultModelSelection: null,
    scripts: [],
    createdAt: "2026-09-07T00:00:00.000Z",
    updatedAt: "2026-09-07T00:00:00.000Z",
  };
}
const first = project("first", "First");
const second = project("second", "Second");
const third = project("raw:third", "Third");
const other = project("other", "Other");
const projects = [first, second, third, other];

describe("settings scope search", () => {
  it("retains an orphan checkout as unavailable so it cannot become server defaults", () => {
    const search = validateSettingsScopeSearch({ checkout: "/retired/folder" });
    expect(search).toEqual({ unsupportedScope: true });
    expect(resolveSettingsScope(search, projects).kind).toBe("unavailable");
  });
});

describe("settings scope resolution", () => {
  it("selects one raw project rather than aggregating entries in the same folder", () => {
    const scope = resolveSettingsScope({ project: first.id }, projects);
    expect(scope).toEqual({ kind: "project", project: first, label: "First" });
    expect(scope.kind === "project" && scope.project).not.toBe(second);
  });

  it("uses the complete raw project ID without interpreting namespace-like prefixes", () => {
    expect(resolveSettingsScope({ project: third.id }, projects)).toEqual({
      kind: "project",
      project: third,
      label: "Third",
    });
    expect(resolveSettingsScope({ project: "third" }, projects).kind).toBe("unavailable");
  });

  it.each([
    { project: "missing" },
    { machine: "removed" },
    { project: "first", machine: "removed" },
    { project: "first", checkout: "deleted" },
    { project: "other", machine: "retired-server" },
    { project: "other", checkout: "retired-server:/same/folder" },
    { project: "first", machine: "retired-server", checkout: "/same/folder" },
  ])("never widens an invalid or stale public search into a write: %j", async (raw) => {
    const scope = resolveSettingsScope(validateSettingsScopeSearch(raw), projects);
    expect(scope.kind).toBe("unavailable");
    const persistServer = vi.fn(async () => {
      throw new Error("Invalid scope reached server mutation");
    });
    const persistClient = vi.fn(() => {
      throw new Error("Invalid scope reached client mutation");
    });
    const save = createScopedSettingsWriter(() => DEFAULT_SERVER_SETTINGS);
    const result = await save(
      (settings) =>
        planScopedSettingsPatch(scope, settings, {
          defaultModelSelection: null,
          inAppNotificationsEnabled: false,
        }),
      persistServer,
      persistClient,
    );
    expect(result.saved).toBe(false);
    expect(result.message).not.toBeNull();
    expect(persistServer).not.toHaveBeenCalled();
    expect(persistClient).not.toHaveBeenCalled();
  });

  it("leaves a removed project unavailable while another entry in its folder remains", () => {
    const search = { project: first.id };
    expect(resolveSettingsScope(search, projects)).toMatchObject({
      kind: "project",
      project: first,
    });
    expect(resolveSettingsScope(search, [second, third]).kind).toBe("unavailable");
  });

  it("does not select another project when the selected last entry is removed", () => {
    const search = { project: second.id };
    expect(resolveSettingsScope(search, projects)).toMatchObject({
      kind: "project",
      project: second,
    });
    expect(resolveSettingsScope(search, [third]).kind).toBe("unavailable");
  });

  it("rejects a cached machine qualifier even when its raw project still exists", () => {
    const search = validateSettingsScopeSearch({
      project: third.id,
      environmentId: "removed-server",
    });
    expect(resolveSettingsScope(search, projects).kind).toBe("unavailable");
  });

  it("selects singular server defaults only when no project or rejected qualifier was requested", () => {
    expect(resolveSettingsScope({}, projects)).toMatchObject({ kind: "server" });
    expect(resolveSettingsScope({ unsupportedScope: true }, projects).kind).toBe("unavailable");
  });
});
