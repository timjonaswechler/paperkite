import {
  DEFAULT_SERVER_SETTINGS,
  ProjectId,
  type ServerSettings,
} from "@t3tools/contracts/single-server";
import { resolveProjectSettings } from "@t3tools/shared/projectSettings";
import { describe, expect, it } from "vite-plus/test";

import { settingInheritanceLayers } from "./SettingInheritance";

const projectId = ProjectId.make("project");

describe("native SDK cleanup-policy inheritance", () => {
  it("retains raw native mode values while distinguishing project and server policy layers", () => {
    const settings = {
      ...DEFAULT_SERVER_SETTINGS,
      worktreeCleanup: {
        mode: "custom" as const,
        rules: DEFAULT_SERVER_SETTINGS.storageCleanup,
      },
      projectSettingsOverrides: {
        [projectId]: { worktreeCleanup: { mode: "off" as const } },
      },
    };
    const layers = settingInheritanceLayers(
      {
        label: "Laptop",
        projectId,
        ...resolveProjectSettings(settings, projectId),
      },
      settings,
      "worktreeCleanup",
    );
    expect(layers.map((layer) => [layer.key, layer.value, layer.effective])).toEqual([
      ["project", "off", true],
      ["environment", "custom", false],
      ["built-in", "Not set", false],
    ]);
  });
});

describe("settingInheritanceLayers", () => {
  it("identifies the background activity profile supplied by each layer", () => {
    const settings = {
      ...DEFAULT_SERVER_SETTINGS,
      backgroundActivity: {
        schemaVersion: 1 as const,
        profile: "performance" as const,
        overrides: {},
      },
    };
    const layers = settingInheritanceLayers(
      {
        label: "Laptop",
        projectId: null,
        ...resolveProjectSettings(settings, projectId),
      },
      settings,
      "backgroundActivity",
    );
    expect(layers.map((layer) => [layer.key, layer.value, layer.effective])).toEqual([
      ["environment", "Performance", true],
      ["built-in", "Balanced", false],
    ]);
  });

  it("shows the checkout's t3.json as a layer for file-backed keys", () => {
    const file = { defaultThreadEnvMode: "worktree" as const };
    const fromFile = settingInheritanceLayers(
      {
        label: "Laptop",
        projectId,
        ...resolveProjectSettings(DEFAULT_SERVER_SETTINGS, projectId, null, file),
      },
      DEFAULT_SERVER_SETTINGS,
      "defaultThreadEnvMode",
    );
    expect(fromFile.map((layer) => [layer.label, layer.value, layer.effective])).toEqual([
      ["Project", "Inherits", false],
      ["Laptop", "Inherits", false],
      ["t3.json", "worktree", true],
      ["Default", "local", false],
    ]);
    const settings = { ...DEFAULT_SERVER_SETTINGS, defaultThreadEnvMode: "local" as const };
    const fromEnvironment = settingInheritanceLayers(
      {
        label: "Laptop",
        projectId,
        ...resolveProjectSettings(settings, projectId, null, file),
      },
      settings,
      "defaultThreadEnvMode",
    );
    expect(fromEnvironment.map((layer) => [layer.value, layer.effective])).toEqual([
      ["Inherits", false],
      ["local", true],
      ["Inherits", false],
      ["local", false],
    ]);
  });
});

it("distinguishes an active project runtime override from server and built-in defaults", () => {
  const settings: ServerSettings = {
    ...DEFAULT_SERVER_SETTINGS,
    defaultRuntimeMode: "auto",
    projectSettingsOverrides: { [projectId]: { defaultRuntimeMode: "approval-required" } },
  };
  const layers = settingInheritanceLayers(
    { label: "Server", projectId, ...resolveProjectSettings(settings, projectId) },
    settings,
    "defaultRuntimeMode",
  );
  expect(layers.map((layer) => [layer.key, layer.value, layer.effective])).toEqual([
    ["project", "approval-required", true],
    ["environment", "auto", false],
    ["built-in", DEFAULT_SERVER_SETTINGS.defaultRuntimeMode, false],
  ]);
});
it("selects the native file-backed built-in value when neither project, server nor file sets it", () => {
  const target = {
    label: "Server",
    projectId,
    ...resolveProjectSettings(DEFAULT_SERVER_SETTINGS, projectId, null, {}),
  };
  const layers = settingInheritanceLayers(target, DEFAULT_SERVER_SETTINGS, "defaultThreadEnvMode");
  expect(layers.map((layer) => [layer.key, layer.value, layer.effective])).toEqual([
    ["project", "Inherits", false],
    ["environment", "Inherits", false],
    ["t3.json", "Inherits", false],
    ["built-in", "local", true],
  ]);
});
