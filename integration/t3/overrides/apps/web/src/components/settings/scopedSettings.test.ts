import {
  DEFAULT_SERVER_SETTINGS,
  ProjectId,
  ProviderInstanceId,
  type ServerSettings,
  type ServerSettingsPatch,
} from "@t3tools/contracts/single-server";
import { applyServerSettingsPatch } from "@t3tools/shared/serverSettings";
import { describe, expect, it, vi } from "vite-plus/test";
import {
  applyPendingScopedWrites,
  createScopedSettingsWriter,
  listProjectOverrides,
  planProjectOverridesClear,
  planScopedSettingsClear,
  planScopedSettingsPatch,
  resolveScopedSettingsTarget,
  scopedIdleCompaction,
  scopedSettingsSource,
  settlePendingScopedWrites,
  type PendingScopedWrite,
} from "./scopedSettings";
import {
  resolveSettingsScope,
  validateSettingsScopeSearch,
  type SettingsProject,
} from "./settingsScope";

const projectId = ProjectId.make("project");
const otherId = ProjectId.make("other");
const entry: SettingsProject = {
  id: projectId,
  projectKey: projectId,
  title: "Project",
  displayName: "Project",
  workspaceRoot: "/workspace/project",
  defaultModelSelection: null,
  scripts: [],
  createdAt: "2026-09-07T00:00:00.000Z",
  updatedAt: "2026-09-07T00:00:00.000Z",
};
const defaults = resolveSettingsScope({}, [entry]);
const project = resolveSettingsScope({ project: projectId }, [entry]);
const settings = (patch: Partial<ServerSettings> = {}): ServerSettings => ({
  ...DEFAULT_SERVER_SETTINGS,
  ...patch,
});
function saving(initial: ServerSettings) {
  let stored = initial;
  const persist = vi.fn(async ({ patch }: { patch: ServerSettingsPatch }) => {
    stored = applyServerSettingsPatch(stored, patch);
    return { _tag: "Success" as const, value: stored };
  });
  return { persist, stored: () => stored };
}

describe("scoped settings targets and plans", () => {
  it("resolves the selected project's effective values and inheritance sources", () => {
    const current = settings({
      defaultRuntimeMode: "auto",
      projectSettingsOverrides: { [projectId]: { defaultRuntimeMode: "full-access" } },
    });
    const target = resolveScopedSettingsTarget(project, current);
    expect(target?.projectId).toBe(projectId);
    expect(target?.settings.defaultRuntimeMode).toBe("full-access");
    expect(scopedSettingsSource(target, ["defaultRuntimeMode"])).toBe("project");
    expect(scopedSettingsSource(target, ["enableAgentBrowserAccess"])).toBe("environment");
    expect(scopedSettingsSource(target, ["defaultRuntimeMode", "enableAgentBrowserAccess"])).toBe(
      "mixed",
    );
    expect(scopedSettingsSource(target, ["enableProviderUpdateChecks"])).toBe("environment");
    expect(resolveScopedSettingsTarget(defaults, current)?.projectId).toBeNull();
    expect(resolveScopedSettingsTarget(project, null)).toBeNull();
  });

  it("reads the actual server's idle compaction mode, including pending writes", () => {
    const current = settings({ compactIdleThreads: false, idleCompaction: "onReturn" });
    expect(scopedIdleCompaction(current)).toEqual({
      mixed: false,
      neverAvailable: true,
      mode: "onReturn",
    });
    expect(
      scopedIdleCompaction(
        applyPendingScopedWrites(current, [{ save: {}, patch: { idleCompaction: "off" } }]),
      ),
    ).toEqual({ mixed: false, neverAvailable: true, mode: "off" });
  });

  it("keeps defaults, project, and local-device writes distinct", async () => {
    const current = settings({
      projectSettingsOverrides: {
        [projectId]: { enableAgentBrowserAccess: false },
        [otherId]: { defaultRuntimeMode: "auto" },
      },
    });
    expect(
      planScopedSettingsPatch(defaults, current, { defaultRuntimeMode: "full-access" }).serverWrite
        ?.patch,
    ).toEqual({ defaultRuntimeMode: "full-access" });
    expect(
      planScopedSettingsPatch(project, current, { defaultRuntimeMode: "full-access" }).serverWrite
        ?.patch,
    ).toEqual({
      projectSettingsOverrides: {
        [projectId]: { enableAgentBrowserAccess: false, defaultRuntimeMode: "full-access" },
      },
    });
    const host = saving(current);
    const client = vi.fn();
    const writer = createScopedSettingsWriter(() => current);
    expect(
      await writer(
        (value) =>
          planScopedSettingsPatch(defaults, value, {
            fontSizeInterface: 15,
            enableProviderUpdateChecks: false,
          }),
        host.persist,
        client,
      ),
    ).toEqual({ saved: true, message: null });
    expect(client).toHaveBeenCalledExactlyOnceWith({ fontSizeInterface: 15 });
    expect(host.persist).toHaveBeenCalledExactlyOnceWith({
      patch: { enableProviderUpdateChecks: false },
    });
    expect(host.stored().projectSettingsOverrides).toEqual(current.projectSettingsOverrides);
  });

  it("scopes browser access but rejects retired devices and server-wide settings atomically", () => {
    expect(
      planScopedSettingsPatch(project, settings(), { enableAgentBrowserAccess: true }).serverWrite
        ?.patch,
    ).toEqual({ projectSettingsOverrides: { [projectId]: { enableAgentBrowserAccess: true } } });
    for (const patch of [
      { enableAgentDeviceAccess: true },
      { simlockDeviceHostsEnabled: true },
      { enableDeviceSupport: true },
      { deviceHosts: [] },
      { enableProviderUpdateChecks: false },
      { browserDefaultViewport: { _tag: "freeform" as const, width: 1440, height: 900 } },
    ]) {
      const plan = planScopedSettingsPatch(project, settings(), {
        defaultRuntimeMode: "full-access",
        ...patch,
      });
      expect(plan).toMatchObject({ serverWrite: null, hasClientWrite: false, clientPatch: {} });
      expect(plan.unavailableReason).not.toBeNull();
    }
    expect(
      planScopedSettingsPatch(project, settings(), { fontSizeInterface: 15 }, { deviceOnly: true }),
    ).toMatchObject({
      serverWrite: null,
      clientPatch: { fontSizeInterface: 15 },
      hasClientWrite: true,
      unavailableReason: null,
    });
  });

  it.each([{ machine: "removed" }, { checkout: "/old" }, { project: "removed" }])(
    "never substitutes defaults for an unavailable scope: %j",
    (raw) => {
      const scope = resolveSettingsScope(validateSettingsScopeSearch(raw), [entry]);
      expect(resolveScopedSettingsTarget(scope, settings())).toBeNull();
      const plan = planScopedSettingsPatch(scope, settings(), {
        defaultRuntimeMode: "full-access",
        fontSizeInterface: 15,
      });
      expect(plan).toMatchObject({ serverWrite: null, clientPatch: {}, hasClientWrite: false });
      expect(plan.unavailableReason).not.toBeNull();
    },
  );

  it("refuses server writes without settings but still permits device-only preferences", async () => {
    const writer = createScopedSettingsWriter(() => null);
    const persist = vi.fn();
    const client = vi.fn();
    expect(
      (
        await writer(
          (value) =>
            planScopedSettingsPatch(defaults, value, { enableProviderUpdateChecks: false }),
          persist,
          client,
        )
      ).saved,
    ).toBe(false);
    expect(persist).not.toHaveBeenCalled();
    expect(
      (
        await writer(
          (value) => planScopedSettingsPatch(defaults, value, { fontSizeInterface: 15 }),
          persist,
          client,
        )
      ).saved,
    ).toBe(true);
    expect(client).toHaveBeenCalledExactlyOnceWith({ fontSizeInterface: 15 });
    expect(
      planScopedSettingsClear(project, null, ["defaultRuntimeMode"]).unavailableReason,
    ).not.toBeNull();
  });

  it("clears only selected overrides and drops entries that become empty", () => {
    const current = settings({
      projectSettingsOverrides: {
        [projectId]: { defaultRuntimeMode: "full-access", enableAgentBrowserAccess: false },
        [otherId]: { defaultRuntimeMode: "auto" },
      },
    });
    expect(listProjectOverrides(current, ["defaultRuntimeMode"])).toEqual([
      { projectId },
      { projectId: otherId },
    ]);
    expect(listProjectOverrides(current, ["enableProviderUpdateChecks"])).toEqual([]);
    expect(
      planScopedSettingsClear(project, current, ["defaultRuntimeMode"]).serverWrite?.patch,
    ).toEqual({ projectSettingsOverrides: { [projectId]: { enableAgentBrowserAccess: false } } });
    expect(
      planProjectOverridesClear(
        current,
        [{ projectId }, { projectId: otherId }],
        ["defaultRuntimeMode"],
      ).serverWrite?.patch,
    ).toEqual({
      projectSettingsOverrides: {
        [projectId]: { enableAgentBrowserAccess: false },
        [otherId]: null,
      },
    });
    expect(
      planScopedSettingsClear(defaults, current, ["defaultRuntimeMode"]).serverWrite,
    ).toBeNull();
  });

  it("resets nonnullable overrides through clear and stores null for nullable model selection", () => {
    const current = settings({
      projectSettingsOverrides: {
        [projectId]: { defaultRuntimeMode: "full-access", enableAgentBrowserAccess: false },
      },
    });
    expect(
      planScopedSettingsClear(project, current, ["defaultRuntimeMode"]).serverWrite?.patch,
    ).toEqual({ projectSettingsOverrides: { [projectId]: { enableAgentBrowserAccess: false } } });
    expect(
      planScopedSettingsPatch(project, current, { defaultModelSelection: null }).serverWrite?.patch,
    ).toEqual({
      projectSettingsOverrides: {
        [projectId]: {
          defaultRuntimeMode: "full-access",
          enableAgentBrowserAccess: false,
          defaultModelSelection: null,
        },
      },
    });
  });

  it("routes favorites and model preferences to the server, not device storage", () => {
    const patch = {
      favorites: [{ provider: ProviderInstanceId.make("codex"), model: "sol" }],
      providerModelPreferences: {},
    };
    expect(planScopedSettingsPatch(defaults, settings(), patch)).toMatchObject({
      clientPatch: {},
      hasClientWrite: false,
      serverWrite: { patch },
    });
    expect(planScopedSettingsPatch(project, settings(), patch).serverWrite).toBeNull();
  });
});

describe("model selection partial patches", () => {
  const codex = ProviderInstanceId.make("codex");
  const claude = ProviderInstanceId.make("claudeAgent");
  const selected = {
    instanceId: codex,
    model: "gpt-5.6",
    options: [{ id: "reasoningEffort", value: "high" }],
  };
  const current = settings({
    projectSettingsOverrides: {
      [projectId]: { defaultModelSelection: selected, textGenerationModelSelection: selected },
    },
  });
  it("drops old options when changing either model or provider", () => {
    expect(
      planScopedSettingsPatch(project, current, {
        defaultModelSelection: { instanceId: claude, model: "claude-opus-4-8" },
        textGenerationModelSelection: { model: "gpt-5.6-mini" },
      }).serverWrite?.patch,
    ).toEqual({
      projectSettingsOverrides: {
        [projectId]: {
          defaultModelSelection: { instanceId: claude, model: "claude-opus-4-8" },
          textGenerationModelSelection: { instanceId: codex, model: "gpt-5.6-mini" },
        },
      },
    });
  });
  it("completes option-only patches from the effective selection", () => {
    const options = [{ id: "reasoningEffort", value: "low" }];
    expect(
      planScopedSettingsPatch(project, current, { textGenerationModelSelection: { options } })
        .serverWrite?.patch.projectSettingsOverrides?.[projectId]?.textGenerationModelSelection,
    ).toEqual({ instanceId: codex, model: "gpt-5.6", options });
    const inherited = settings({ textGenerationModelSelection: selected });
    expect(
      planScopedSettingsPatch(project, inherited, { textGenerationModelSelection: { options } })
        .serverWrite?.patch.projectSettingsOverrides?.[projectId]?.textGenerationModelSelection,
    ).toEqual({ instanceId: codex, model: "gpt-5.6", options });
  });
});

describe("scoped writer failure detection", () => {
  it.each([
    { patch: { enableProviderUpdateChecks: false } },
    { patch: { threadTitleInstructions: "Read tests" } },
  ])("rejects silently dropped defaults: $patch", async ({ patch }) => {
    const current = settings({ enableProviderUpdateChecks: true, threadTitleInstructions: "" });
    const writer = createScopedSettingsWriter(() => current);
    expect(
      await writer(
        (value) => planScopedSettingsPatch(defaults, value, patch),
        async () => ({ _tag: "Success", value: current }),
        vi.fn(),
      ),
    ).toEqual({ saved: false, message: "The server does not support this setting." });
  });
  it("rejects a dropped nested project key", async () => {
    const current = settings();
    const writer = createScopedSettingsWriter(() => current);
    expect(
      (
        await writer(
          (value) => planScopedSettingsPatch(project, value, { defaultRuntimeMode: "full-access" }),
          async () => ({ _tag: "Success", value: current }),
          vi.fn(),
        )
      ).saved,
    ).toBe(false);
  });
  it("accepts unchanged values and server-normalized text", async () => {
    const current = settings({ threadTitleInstructions: "Read tests" });
    const writer = createScopedSettingsWriter(() => current);
    for (const text of ["Read tests", " Read tests "]) {
      expect(
        await writer(
          (value) => planScopedSettingsPatch(defaults, value, { threadTitleInstructions: text }),
          async () => ({ _tag: "Success", value: current }),
          vi.fn(),
        ),
      ).toEqual({ saved: true, message: null });
    }
  });
  it.each([{ _tag: "Failure" as const }, { _tag: "Success" as const }])(
    "does not claim a save for $ _tag without a returned value",
    async (result) => {
      const writer = createScopedSettingsWriter(() => settings());
      expect(
        await writer(
          (value) =>
            planScopedSettingsPatch(defaults, value, { enableProviderUpdateChecks: false }),
          async () => result,
          vi.fn(),
        ),
      ).toEqual({ saved: false, message: "Setting not saved" });
    },
  );
});

describe("rapid project saves", () => {
  it("retains every edit and reset while config trails, including a late first-save echo", async () => {
    let copy = settings({
      projectSettingsOverrides: { [projectId]: { enableAgentBrowserAccess: false } },
    });
    const host = saving(copy);
    const writer = createScopedSettingsWriter(() => copy);
    const edit = (patch: ServerSettingsPatch) =>
      writer((value) => planScopedSettingsPatch(project, value, patch), host.persist, vi.fn());
    await Promise.all([
      edit({ defaultRuntimeMode: "full-access" }),
      writer(
        (value) => planScopedSettingsClear(project, value, ["enableAgentBrowserAccess"]),
        host.persist,
        vi.fn(),
      ),
      edit({ responseStreamingMode: "paragraph" }),
    ]);
    expect(host.stored().projectSettingsOverrides[projectId]).toEqual({
      defaultRuntimeMode: "full-access",
      responseStreamingMode: "paragraph",
    });
    copy = (await host.persist.mock.results[0]!.value).value;
    await edit({ threadTitleInstructions: "Be concise" });
    expect(host.stored().projectSettingsOverrides[projectId]).toEqual({
      defaultRuntimeMode: "full-access",
      responseStreamingMode: "paragraph",
      threadTitleInstructions: "Be concise",
    });
  });
  it.each(["remote", "previous save"] as const)(
    "keeps the correct base when a %s push arrives during a save",
    async (push) => {
      let copy = settings();
      const host = saving(copy);
      const writer = createScopedSettingsWriter(() => copy);
      const edit = (patch: ServerSettingsPatch) =>
        writer((value) => planScopedSettingsPatch(project, value, patch), host.persist, vi.fn());
      await edit({ defaultRuntimeMode: "full-access" });
      const previous = host.stored();
      const persist = host.persist.getMockImplementation()!;
      host.persist.mockImplementationOnce(async (request) => {
        const response = await persist(request);
        if (push === "remote") {
          await persist({
            patch: {
              projectSettingsOverrides: { [projectId]: { enableAgentBrowserAccess: false } },
            },
          });
          copy = host.stored();
        } else copy = { ...previous };
        return response;
      });
      await edit({ responseStreamingMode: "paragraph" });
      await edit({ threadTitleInstructions: "Be concise" });
      expect(host.stored().projectSettingsOverrides[projectId]).toEqual(
        push === "remote"
          ? { enableAgentBrowserAccess: false, threadTitleInstructions: "Be concise" }
          : {
              defaultRuntimeMode: "full-access",
              responseStreamingMode: "paragraph",
              threadTitleInstructions: "Be concise",
            },
      );
    },
  );
  it("propagates thrown failures, remains retryable, and rebases on a subsequent foreign push", async () => {
    let copy = settings();
    const host = saving(copy);
    const writer = createScopedSettingsWriter(() => copy);
    const edit = (patch: ServerSettingsPatch) =>
      writer((value) => planScopedSettingsPatch(project, value, patch), host.persist, vi.fn());
    const failure = new Error("Disconnected");
    host.persist.mockRejectedValueOnce(failure);
    await expect(edit({ defaultRuntimeMode: "full-access" })).rejects.toBe(failure);
    expect((await edit({ defaultRuntimeMode: "full-access" })).saved).toBe(true);
    await host.persist({
      patch: { projectSettingsOverrides: { [projectId]: { enableAgentBrowserAccess: false } } },
    });
    copy = host.stored();
    await edit({ responseStreamingMode: "paragraph" });
    expect(host.stored().projectSettingsOverrides[projectId]).toEqual({
      enableAgentBrowserAccess: false,
      responseStreamingMode: "paragraph",
    });
  });
});

describe("pending scoped writes", () => {
  it("projects in-flight values until their echo and follows newer server state", () => {
    const current = settings({ defaultRuntimeMode: "auto" });
    const save = {};
    const patch = { defaultRuntimeMode: "full-access" as const };
    const writes: readonly PendingScopedWrite[] = [{ save, patch }];
    const saved = settings(patch);
    expect(applyPendingScopedWrites(current, writes).defaultRuntimeMode).toBe("full-access");
    const waiting = settlePendingScopedWrites(writes, save, current, saved);
    expect(waiting).toHaveLength(1);
    expect(applyPendingScopedWrites(current, waiting).defaultRuntimeMode).toBe("full-access");
    const foreign = settings({ defaultRuntimeMode: "approval-required" });
    expect(applyPendingScopedWrites(foreign, waiting).defaultRuntimeMode).toBe("approval-required");
    expect(settlePendingScopedWrites(writes, save, saved, saved)).toEqual([]);
    expect(settlePendingScopedWrites(writes, save, current)).toEqual([]);
    expect(settlePendingScopedWrites(writes, save, null, saved)).toEqual([]);
  });
  it("settles only its own save and discards a stale settled projection", () => {
    const first = {};
    const second = {};
    const current = settings();
    const stale = settings({ defaultRuntimeMode: "auto" });
    const writes: readonly PendingScopedWrite[] = [
      { save: first, patch: { enableAgentBrowserAccess: false } },
      { save: second, patch: { responseStreamingMode: "paragraph" } },
      { save: {}, patch: { defaultRuntimeMode: "auto" }, settledOver: stale },
    ];
    expect(settlePendingScopedWrites(writes, first, current)).toEqual([
      { save: second, patch: { responseStreamingMode: "paragraph" } },
    ]);
  });
});
