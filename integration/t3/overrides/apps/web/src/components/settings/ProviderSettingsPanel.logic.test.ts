import {
  isManagedDriverAllowed,
  ManagedPolicySummary,
  ProviderDriverKind,
  ProjectId,
  ProviderInstanceId,
  type ServerSettings,
} from "@t3tools/contracts/single-server";
import { describe, expect, it } from "vite-plus/test";
import * as Schema from "effect/Schema";
import { managedInstanceLocks } from "../../state/managedPolicy";

import {
  classifyProviderEnvironmentAccess,
  buildProviderInstanceOverridePatch,
  resolveRemoteOperateAccess,
} from "./ProviderSettingsPanel.logic";

const decodeManagedPolicy = Schema.decodeSync(ManagedPolicySummary);

describe("buildProviderInstanceOverridePatch", () => {
  const projectId = ProjectId.make("project-a");
  const instanceId = ProviderInstanceId.make("codex_work");

  it("writes the same choice only to the explicitly selected projects", () => {
    const siblingId = ProjectId.make("project-a-worktree");
    const settings: Pick<ServerSettings, "projectSettingsOverrides"> = {
      projectSettingsOverrides: {
        [siblingId]: { defaultRuntimeMode: "auto" },
      },
    };

    expect(
      buildProviderInstanceOverridePatch(settings, [projectId, siblingId], instanceId, false),
    ).toEqual({
      [projectId]: { providerInstances: { [instanceId]: { enabled: false } } },
      [siblingId]: {
        defaultRuntimeMode: "auto",
        providerInstances: { [instanceId]: { enabled: false } },
      },
    });
  });

  it("resets the only override by clearing the whole project entry", () => {
    const settings: Pick<ServerSettings, "projectSettingsOverrides"> = {
      projectSettingsOverrides: {
        [projectId]: { providerInstances: { [instanceId]: { enabled: true } } },
      },
    };

    expect(
      buildProviderInstanceOverridePatch(settings, [projectId], instanceId, undefined),
    ).toEqual({ [projectId]: null });
  });

  it("sends providerInstances: {} explicitly when clearing the last instance override leaves other keys", () => {
    const settings: Pick<ServerSettings, "projectSettingsOverrides"> = {
      projectSettingsOverrides: {
        [projectId]: {
          defaultRuntimeMode: "auto",
          providerInstances: { [instanceId]: { enabled: true } },
        },
      },
    };

    expect(
      buildProviderInstanceOverridePatch(settings, [projectId], instanceId, undefined),
    ).toEqual({
      [projectId]: { defaultRuntimeMode: "auto", providerInstances: {} },
    });
  });
});

it("resets one provider choice without mutating siblings or unrelated projects", () => {
  const projectId = ProjectId.make("raw:project");
  const sibling = ProjectId.make("unselected");
  const selected = ProviderInstanceId.make("codex-work");
  const other = ProviderInstanceId.make("other-provider");
  const settings: Pick<ServerSettings, "projectSettingsOverrides"> = {
    projectSettingsOverrides: {
      [projectId]: {
        defaultRuntimeMode: "auto",
        providerInstances: { [selected]: { enabled: false }, [other]: { enabled: true } },
      },
      [sibling]: { providerInstances: { [selected]: { enabled: true } } },
    },
  };
  expect(buildProviderInstanceOverridePatch(settings, [projectId], selected, undefined)).toEqual({
    [projectId]: { defaultRuntimeMode: "auto", providerInstances: { [other]: { enabled: true } } },
  });
  expect(settings.projectSettingsOverrides).toEqual({
    [projectId]: {
      defaultRuntimeMode: "auto",
      providerInstances: { [selected]: { enabled: false }, [other]: { enabled: true } },
    },
    [sibling]: { providerInstances: { [selected]: { enabled: true } } },
  });
});

describe("single-server operator access", () => {
  it("does not grant access before session state loads", () => {
    expect(resolveRemoteOperateAccess({ session: null, isPending: true, hasError: false })).toBe(
      "pending",
    );
    expect(resolveRemoteOperateAccess({ session: null, isPending: false, hasError: false })).toBe(
      "denied",
    );
  });
  it("admits the connected operator without historical user-auth grants", () => {
    expect(
      resolveRemoteOperateAccess({
        session: { mode: "unsafe-no-auth", connected: true },
        isPending: false,
        hasError: false,
      }),
    ).toBe("granted");
    expect(
      resolveRemoteOperateAccess({
        session: { mode: "unsafe-no-auth", connected: false },
        isPending: false,
        hasError: false,
      }),
    ).toBe("pending");
  });
  it("never turns an access-state error into operator authority", () => {
    expect(
      resolveRemoteOperateAccess({
        session: { mode: "unsafe-no-auth", connected: true },
        isPending: false,
        hasError: true,
      }),
    ).toBe("denied");
  });
  it("keeps operator admission separate from actual Managed Policy driver restrictions and locks", () => {
    const codex = ProviderDriverKind.make("codex");
    const policy = decodeManagedPolicy({
      organization: "Example",
      lockedSettings: [],
      limits: {
        providers: {
          allowedDrivers: [codex],
          lockedInstanceFields: {
            codex: ["config.binaryPath", "environment.API_TOKEN", "environment"],
          },
        },
      },
    });
    expect(
      resolveRemoteOperateAccess({
        session: { mode: "unsafe-no-auth", connected: true },
        isPending: false,
        hasError: false,
      }),
    ).toBe("granted");
    expect(isManagedDriverAllowed(policy, codex)).toBe(true);
    expect(isManagedDriverAllowed(policy, ProviderDriverKind.make("claudeAgent"))).toBe(false);
    const locks = managedInstanceLocks(policy, codex);
    expect(locks?.configKeys).toEqual(new Set(["binaryPath"]));
    expect(locks?.environmentNames).toEqual(new Set(["API_TOKEN"]));
    expect(locks?.wholeEnvironment).toBe(true);
    expect(managedInstanceLocks(undefined, codex)).toBeUndefined();
  });
});
describe("provider settings access presentation", () => {
  it.each([
    {
      connectionPhase: "blocked",
      hasServerConfig: true,
      operateAccess: "granted",
      expected: { kind: "error" },
    },
    {
      connectionPhase: "offline",
      hasServerConfig: true,
      operateAccess: "granted",
      expected: { kind: "unavailable" },
    },
    {
      connectionPhase: "connected",
      hasServerConfig: false,
      operateAccess: "granted",
      expected: { kind: "loading", reason: "config" },
    },
    {
      connectionPhase: "connected",
      hasServerConfig: true,
      operateAccess: "pending",
      expected: { kind: "loading", reason: "permissions" },
    },
    {
      connectionPhase: "connected",
      hasServerConfig: true,
      operateAccess: "denied",
      expected: { kind: "read-only" },
    },
    {
      connectionPhase: "connected",
      hasServerConfig: true,
      operateAccess: "granted",
      expected: { kind: "editable" },
    },
  ] satisfies ReadonlyArray<
    Parameters<typeof classifyProviderEnvironmentAccess>[0] & {
      expected: ReturnType<typeof classifyProviderEnvironmentAccess>;
    }
  >)(
    "renders $connectionPhase/$operateAccess without broadening access",
    ({ expected, ...input }) => {
      expect(classifyProviderEnvironmentAccess(input)).toEqual(expected);
    },
  );
});
