import { ProviderInstanceId, type ServerInfo } from "@t3tools/contracts/single-server";
import { describe, expect, it, vi } from "vite-plus/test";
import {
  collectServerUpdateTarget,
  createUpdateEverythingRunner,
  describeUpdateEverything,
  runUpdateEverything,
  type UpdateEverythingPlan,
  type UpdateEverythingServer,
  type UpdateEverythingSteps,
} from "./updateEverything.logic";

const codex = ProviderInstanceId.make("codex-personal");
const claude = ProviderInstanceId.make("claude-work");
function server(overrides: Partial<UpdateEverythingServer> = {}): UpdateEverythingServer {
  return {
    label: "Current server",
    serverConfig: {
      environment: {
        label: "Current server",
        platform: { os: "linux", arch: "x64" },
        serverVersion: "0.0.40",
        capabilities: { repositoryIdentity: true, serverSelfUpdate: "boot-service" },
      },
    },
    connected: true,
    canMaintain: true,
    updateState: { status: "idle" },
    ...overrides,
  };
}
function withInfo(info: Partial<ServerInfo>): UpdateEverythingServer {
  const current = server();
  if (!current.serverConfig) throw new Error("Fixture requires server metadata");
  return {
    ...current,
    serverConfig: {
      ...current.serverConfig,
      environment: { ...current.serverConfig.environment, ...info },
    },
  };
}
function plan(): UpdateEverythingPlan {
  return {
    desktop: { version: "0.0.60", downloaded: false },
    server: { serverLabel: "Current server", selfUpdate: "boot-service", targetVersion: "0.0.50" },
    providers: [
      { instanceId: codex, label: "Personal Codex", version: "0.54.0" },
      { instanceId: claude, label: "Work Claude", version: "2.0.9" },
    ],
    skippedServer: null,
  };
}
function steps(overrides: Partial<UpdateEverythingSteps> = {}): UpdateEverythingSteps {
  return {
    plan: plan(),
    confirm: vi.fn(async () => true),
    updateProviders: vi.fn<UpdateEverythingSteps["updateProviders"]>(async () => [
      { instanceId: codex, status: "updated", message: null },
      { instanceId: claude, status: "updated", message: null },
    ]),
    updateServer: vi.fn<UpdateEverythingSteps["updateServer"]>(async () => ({ status: "updated" })),
    downloadDesktop: vi.fn(async () => true),
    confirmRestart: vi.fn(async () => true),
    installDesktop: vi.fn(async () => true),
    ...overrides,
  };
}

describe("the actual server's update eligibility", () => {
  it("builds one direct target and does not offer current, unavailable, denied or busy servers", () => {
    expect(collectServerUpdateTarget(server(), "0.0.50")).toEqual({
      target: {
        serverLabel: "Current server",
        selfUpdate: "boot-service",
        installation: undefined,
        desktopAppUpdate: false,
        targetVersion: "0.0.50",
      },
      skipped: null,
    });
    expect(collectServerUpdateTarget(withInfo({ serverVersion: "0.0.50" }), "0.0.50")).toEqual({
      target: null,
      skipped: null,
    });
    for (const [state, expected] of [
      [server({ connected: false, connectionError: "Connection lost" }), "Connection lost"],
      [server({ connected: false }), "not connected"],
      [server({ serverConfig: null }), "still loading"],
      [server({ canMaintain: false }), "no permission"],
      [
        server({
          updateState: {
            status: "running",
            stage: "downloading",
            fromVersion: "0.0.40",
            targetVersion: "0.0.50",
          },
        }),
        "already updating",
      ],
    ] as const) {
      expect(collectServerUpdateTarget(state, "0.0.50")).toEqual({
        target: null,
        skipped: expected,
      });
    }
  });

  it("retains policy, release-track and desktop-control guards", () => {
    const current = server();
    if (!current.serverConfig) throw new Error("Fixture requires server metadata");
    expect(
      collectServerUpdateTarget(
        {
          ...current,
          serverConfig: {
            ...current.serverConfig,
            managedPolicy: {
              organization: "Example Corp",
              lockedSettings: [],
              limits: { updates: { mode: "off" } },
            },
          },
        },
        "0.0.50",
      ),
    ).toEqual({ target: null, skipped: "Example Corp manages T3 Code updates." });
    expect(
      collectServerUpdateTarget(withInfo({ serverVersion: "0.0.49-nightly.20261001.3" }), "0.0.50"),
    ).toEqual({ target: null, skipped: "on the nightly channel" });
    expect(
      collectServerUpdateTarget(withInfo({ capabilities: { repositoryIdentity: true } }), "0.0.50"),
    ).toEqual({ target: null, skipped: "needs a manual update" });
    expect(
      collectServerUpdateTarget(
        {
          ...current,
          serverConfig: {
            ...current.serverConfig,
            environment: {
              ...current.serverConfig.environment,
              serverVersion: "0.0.49-nightly.20261001.1",
            },
            managedPolicy: {
              organization: "Example Corp",
              lockedSettings: [],
              limits: { updates: { mode: "auto", allowNightly: false } },
            },
          },
        },
        "0.0.50-nightly.20261002.1",
      ),
    ).toEqual({
      target: null,
      skipped: "Example Corp manages T3 Code updates. Only stable releases can be installed.",
    });
    expect(
      collectServerUpdateTarget(
        withInfo({
          capabilities: { repositoryIdentity: true, serverSelfUpdate: "desktop-managed" },
        }),
        "0.0.50",
      ),
    ).toEqual({ target: null, skipped: "update the desktop app on this server" });
  });
});

describe("mixed desktop, server and provider work", () => {
  it("keeps real resources distinct, with per-provider settled failures", async () => {
    const input = steps({
      updateProviders: async () => [
        { instanceId: codex, status: "updated", message: "New sessions use the new CLI" },
        { instanceId: claude, status: "failed", message: "CLI install denied" },
      ],
      updateServer: async () => ({ status: "failed", message: "Preflight refused" }),
      installDesktop: async () => false,
    });
    const result = await runUpdateEverything(input);
    const view = describeUpdateEverything(input.plan, { phase: "settled", result });
    expect(
      view.rows.map((row) => [row.kind, row.label, row.version, row.status, row.message]),
    ).toEqual([
      ["desktop", "This app", "0.0.60", "failed", "Could not install update"],
      ["server", "Current server", "0.0.50", "failed", "Preflight refused"],
      ["provider", "Personal Codex", "0.54.0", "updated", "New sessions use the new CLI"],
      ["provider", "Work Claude", "2.0.9", "failed", "CLI install denied"],
    ]);
  });

  it("cancels before dispatch and shares confirmation/work for repeated clicks", async () => {
    const confirmation = Promise.withResolvers<boolean>();
    const confirmed = Promise.withResolvers<void>();
    const input = steps({
      stageServer: vi.fn(async () => {}),
      confirm: () => {
        confirmed.resolve();
        return confirmation.promise;
      },
    });
    const run = createUpdateEverythingRunner();
    const first = run(input);
    const duplicate = run(input);
    expect(duplicate).toBe(first);
    await confirmed.promise;
    confirmation.resolve(false);
    expect((await first).status).toBe("cancelled");
    expect(input.stageServer).not.toHaveBeenCalled();
    expect(input.updateProviders).not.toHaveBeenCalled();
    expect(input.updateServer).not.toHaveBeenCalled();
    expect(input.downloadDesktop).not.toHaveBeenCalled();
    expect(input.installDesktop).not.toHaveBeenCalled();
    const next = steps();
    await run(next);
    expect(next.updateProviders).toHaveBeenCalledOnce();
    expect(next.updateServer).toHaveBeenCalledOnce();
  });

  it("stages and downloads while providers run, waits for both gates, and installs last", async () => {
    const providersReady = Promise.withResolvers<void>();
    const stageReady = Promise.withResolvers<void>();
    const downloadReady = Promise.withResolvers<void>();
    const providersStarted = Promise.withResolvers<void>();
    const serverStarted = Promise.withResolvers<void>();
    const serverPhase = Promise.withResolvers<void>();
    const events: string[] = [];
    const input = steps({
      stageServer: async (target) => {
        expect(target.targetVersion).toBe("0.0.50");
        events.push("stage");
        await stageReady.promise;
        events.push("staged");
      },
      downloadDesktop: async () => {
        events.push("download");
        await downloadReady.promise;
        events.push("downloaded");
        return true;
      },
      updateProviders: async () => {
        events.push("providers");
        providersStarted.resolve();
        await providersReady.promise;
        events.push("providers done");
        return [
          { instanceId: codex, status: "updated", message: null },
          { instanceId: claude, status: "updated", message: null },
        ];
      },
      updateServer: async () => {
        events.push("server");
        serverStarted.resolve();
        return { status: "updated" };
      },
      installDesktop: async () => {
        events.push("install");
        return true;
      },
      onProgress: (progress) => {
        if (progress.phase === "server") serverPhase.resolve();
      },
    });
    const run = createUpdateEverythingRunner();
    const running = run(input);
    await providersStarted.promise;
    expect(run(input)).toBe(running);
    expect(events).toEqual(["stage", "download", "providers"]);
    providersReady.resolve();
    await serverPhase.promise;
    expect(events).toEqual(["stage", "download", "providers", "providers done"]);
    stageReady.resolve();
    await serverStarted.promise;
    expect(events).toEqual([
      "stage",
      "download",
      "providers",
      "providers done",
      "staged",
      "server",
    ]);
    downloadReady.resolve();
    expect((await running).desktop).toEqual({ status: "restarting" });
    expect(events).toEqual([
      "stage",
      "download",
      "providers",
      "providers done",
      "staged",
      "server",
      "downloaded",
      "install",
    ]);
  });

  it("retains staging and provider failures while letting the authoritative server updater retry", async () => {
    const input = steps({
      stageServer: async () => {
        throw new Error("Stage network failure");
      },
      updateProviders: async () => [
        { instanceId: codex, status: "failed", message: "Codex update failed" },
        { instanceId: claude, status: "interrupted", message: "Cancelled by operator" },
      ],
      downloadDesktop: async () => false,
    });
    const result = await runUpdateEverything(input);
    expect(result.stagingFailure).toBe("Stage network failure");
    expect(result.server).toEqual({ status: "updated" });
    expect(result.providers).toEqual([
      { instanceId: codex, status: "failed", message: "Codex update failed" },
      { instanceId: claude, status: "interrupted", message: "Cancelled by operator" },
    ]);
    expect(result.desktop).toEqual({ status: "failed", message: "Could not download update" });
    expect(input.installDesktop).not.toHaveBeenCalled();
  });

  it("does not interpret a missing provider outcome as successful", async () => {
    const result = await runUpdateEverything(steps({ updateProviders: async () => [] }));
    expect(result.providers.map((outcome) => [outcome.instanceId, outcome.status])).toEqual([
      [codex, "interrupted"],
      [claude, "interrupted"],
    ]);
  });

  it("postpones installation without losing successful updates, including already downloaded apps", async () => {
    const target = plan();
    const input = steps({
      plan: { ...target, desktop: { version: "0.0.60", downloaded: true } },
      confirmRestart: async () => false,
    });
    const result = await runUpdateEverything(input);
    expect(result.desktop).toEqual({ status: "postponed" });
    expect(result.server).toEqual({ status: "updated" });
    expect(result.providers.map((outcome) => outcome.status)).toEqual(["updated", "updated"]);
    expect(input.downloadDesktop).not.toHaveBeenCalled();
    expect(input.installDesktop).not.toHaveBeenCalled();
  });

  it.each([
    { step: "staging", abortInStage: true },
    { step: "download", abortInStage: false },
  ])("stops later dispatch when cancellation arrives during $step", async ({ abortInStage }) => {
    const abort = new AbortController();
    const input = steps({
      signal: abort.signal,
      stageServer: vi.fn(async () => {
        if (abortInStage) abort.abort();
      }),
      downloadDesktop: vi.fn(async () => {
        if (!abortInStage) abort.abort();
        return true;
      }),
    });
    const result = await runUpdateEverything(input);
    expect(result.status).toBe("cancelled");
    expect(result.server).toEqual({ status: "skipped" });
    expect(result.desktop).toEqual(abortInStage ? null : { status: "postponed" });
    expect(result.providers).toEqual([]);
    expect(input.stageServer).toHaveBeenCalledTimes(1);
    expect(input.downloadDesktop).toHaveBeenCalledTimes(abortInStage ? 0 : 1);
    expect(input.updateProviders).not.toHaveBeenCalled();
    expect(input.updateServer).not.toHaveBeenCalled();
    expect(input.confirmRestart).not.toHaveBeenCalled();
    expect(input.installDesktop).not.toHaveBeenCalled();
  });

  it("cancels future dispatch after provider work, without claiming to roll back accepted work", async () => {
    const abort = new AbortController();
    const input = steps({
      signal: abort.signal,
      updateProviders: async () => {
        abort.abort();
        return [
          { instanceId: codex, status: "updated", message: null },
          { instanceId: claude, status: "failed", message: "Denied" },
        ];
      },
    });
    const result = await runUpdateEverything(input);
    expect(result.status).toBe("cancelled");
    expect(result.server).toEqual({ status: "skipped" });
    expect(result.desktop).toEqual({ status: "postponed" });
    expect(result.providers.map((outcome) => outcome.status)).toEqual(["updated", "failed"]);
    expect(input.updateServer).not.toHaveBeenCalled();
    expect(input.installDesktop).not.toHaveBeenCalled();

    const lateAbort = new AbortController();
    const accepted = await runUpdateEverything(
      steps({
        signal: lateAbort.signal,
        installDesktop: async () => {
          lateAbort.abort();
          return true;
        },
      }),
    );
    expect(accepted.desktop).toEqual({ status: "restarting" });
    expect(accepted.status).toBe("completed");
  });
});
