import { DEFAULT_SERVER_SETTINGS, ProjectId } from "@t3tools/contracts/single-server";
import { applyServerSettingsPatch } from "@t3tools/shared/serverSettings";
import { expect, it, vi } from "vite-plus/test";
import type { Project } from "../../types";
import { createScopedSettingsWriter, planScopedSettingsClear } from "./scopedSettings";
import { validateSettingsScopeSearch } from "./settingsScope";
import {
  planSingleServerSettingsPatch,
  resolveSingleServerSettingsScope,
  singleServerSettingsGroups,
} from "./singleServerSettingsScope";
function project(id = "project"): Project {
  return {
    id: ProjectId.make(id),
    title: "Same folder",
    workspaceRoot: "/work/folder",
    defaultModelSelection: null,
    scripts: [],
    createdAt: "2026-09-07T00:00:00.000Z",
    updatedAt: "2026-09-07T00:00:00.000Z",
  };
}
it("keeps projects in the same folder separate by exact raw ID", () => {
  expect(
    singleServerSettingsGroups([project(), project("second")])
      .map((group) => group.projectKey)
      .toSorted(),
  ).toEqual(["project", "second"]);
});
it("writes defaults directly, and project overrides only under the raw project ID", () => {
  const groups = singleServerSettingsGroups([project(), project("old-server:project")]);
  const defaults = resolveSingleServerSettingsScope({}, groups);
  expect(
    planSingleServerSettingsPatch(defaults, DEFAULT_SERVER_SETTINGS, {
      defaultModelSelection: null,
    }).serverWrite?.patch,
  ).toEqual({ defaultModelSelection: null });
  const scope = resolveSingleServerSettingsScope({ project: "project" }, groups);
  expect(
    planSingleServerSettingsPatch(scope, DEFAULT_SERVER_SETTINGS, {
      defaultRuntimeMode: "full-access",
    }).serverWrite?.patch,
  ).toEqual({ projectSettingsOverrides: { project: { defaultRuntimeMode: "full-access" } } });
  expect(resolveSingleServerSettingsScope({ project: "old-server:project" }, groups).kind).toBe(
    "project",
  );
  const existing = {
    ...DEFAULT_SERVER_SETTINGS,
    projectSettingsOverrides: {
      project: { defaultRuntimeMode: "full-access" as const, defaultModelSelection: null },
    },
  };
  expect(
    planScopedSettingsClear(scope, existing, ["defaultRuntimeMode"]).serverWrite?.patch,
  ).toEqual({ projectSettingsOverrides: { project: { defaultModelSelection: null } } });
});
it.each([
  { machine: "old-server" },
  { environmentId: "old-server" },
  { project: "old-server:project" },
  { project: "project", checkout: "old-server:/work/folder" },
  { project: "removed" },
])("never broadens a stale settings query into server or client writes: %j", (raw) => {
  const scope = resolveSingleServerSettingsScope(
    validateSettingsScopeSearch(raw),
    singleServerSettingsGroups([project()]),
  );
  expect(scope.kind).toBe("unavailable");
  const plan = planSingleServerSettingsPatch(scope, DEFAULT_SERVER_SETTINGS, {
    defaultModelSelection: null,
    inAppNotificationsEnabled: false,
  });
  expect(plan).toMatchObject({ serverWrite: null, clientPatch: {}, hasClientWrite: false });
  expect(plan.unavailableReason).not.toBeNull();
});
it("rejects server-wide or device keys in a project without partially writing the patch", () => {
  const scope = resolveSingleServerSettingsScope(
    { project: "project" },
    singleServerSettingsGroups([project()]),
  );
  const plan = planSingleServerSettingsPatch(scope, DEFAULT_SERVER_SETTINGS, {
    defaultModelSelection: null,
    inAppNotificationsEnabled: false,
  });
  expect(plan).toMatchObject({ serverWrite: null, clientPatch: {}, hasClientWrite: false });
  expect(
    planSingleServerSettingsPatch(
      scope,
      DEFAULT_SERVER_SETTINGS,
      { inAppNotificationsEnabled: false },
      { deviceOnly: true },
    ),
  ).toMatchObject({
    serverWrite: null,
    clientPatch: { inAppNotificationsEnabled: false },
    hasClientWrite: true,
  });
});
it("serializes writes over server responses even before the live settings echo arrives", async () => {
  const scope = resolveSingleServerSettingsScope(
    { project: "project" },
    singleServerSettingsGroups([project()]),
  );
  const writer = createScopedSettingsWriter(() => DEFAULT_SERVER_SETTINGS);
  let stored = DEFAULT_SERVER_SETTINGS;
  const persist = vi.fn(async ({ patch }) => {
    stored = applyServerSettingsPatch(stored, patch);
    return { _tag: "Success" as const, value: stored };
  });
  await Promise.all([
    writer(
      (settings) =>
        planSingleServerSettingsPatch(scope, settings, { defaultRuntimeMode: "full-access" }),
      persist,
      vi.fn(),
    ),
    writer(
      (settings) => planSingleServerSettingsPatch(scope, settings, { defaultModelSelection: null }),
      persist,
      vi.fn(),
    ),
  ]);
  expect(persist.mock.calls[1]?.[0].patch).toEqual({
    projectSettingsOverrides: {
      project: { defaultRuntimeMode: "full-access", defaultModelSelection: null },
    },
  });
});
it("reports a server that silently drops a supported-settings write", async () => {
  const scope = resolveSingleServerSettingsScope({}, []);
  const writer = createScopedSettingsWriter(() => DEFAULT_SERVER_SETTINGS);
  const result = await writer(
    (settings) =>
      planSingleServerSettingsPatch(scope, settings, { enableProviderUpdateChecks: false }),
    async () => ({ _tag: "Success", value: DEFAULT_SERVER_SETTINGS }),
    vi.fn(),
  );
  expect(result.saved).toBe(false);
});
