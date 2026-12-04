import { useAtomValue } from "@effect/atom-react";
import { safeErrorLogAttributes } from "@t3tools/client-runtime/errors";
import { request, subscribe, type RpcInput } from "@t3tools/client-runtime/single-server/rpc";
import {
  createAtomCommandScheduler,
  createCommand,
  createRpcCommand,
  createRpcQueryAtomFamily,
  createRpcSubscriptionAtomFamily,
  createSubscriptionAtomFamily,
} from "@t3tools/client-runtime/single-server/state/runtime";
import { createServerAtoms } from "@t3tools/client-runtime/single-server/state/server";
import type { UsageSummary } from "@t3tools/contracts";
import {
  DEFAULT_SERVER_SETTINGS,
  WS_METHODS,
  type ServerProvider,
} from "@t3tools/contracts/single-server";
import { mergeWithDefaultKeybindings } from "@t3tools/shared/keybindings";
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";
import { AsyncResult, Atom } from "effect/reactivity";
import * as Result from "effect/Result";
import * as Stream from "effect/Stream";
import { connectionAtomRuntime } from "../connection/runtime";
import { appAtomRegistry } from "../rpc/atomRegistry";
import {
  recordFetchedWorkspaceSnapshot,
  withFetchedMachineCatalogs,
  withFetchedWorkspaceSnapshots,
  type FetchedMachineCatalog,
  type FetchedWorkspaceSnapshot,
} from "./providerSnapshots";
import { reuseProvidersIgnoringCheckedAt } from "./serverProviders.logic";
import { createServerUpdateCommands } from "./serverUpdates";

const scheduler = createAtomCommandScheduler();
const configConcurrency = { mode: "serial" as const, key: () => "server" };
const workflowDefinitionScheduler = createAtomCommandScheduler();
const workflowRunConcurrency = {
  mode: "singleFlight" as const,
  key: (input: { runId: string }) => input.runId,
};
const workflowDefinitionConcurrency = {
  mode: "serial" as const,
  key: (input: { name: string }) => input.name,
};
const workflowsLive = createRpcSubscriptionAtomFamily(connectionAtomRuntime, {
  label: "server:workflows-live",
  tag: WS_METHODS.workflowsSubscribe,
});
const base = createServerAtoms(connectionAtomRuntime);
export const EMPTY_SERVER_PROVIDERS: ReadonlyArray<ServerProvider> = [];
const fetchedCatalogsAtom = Atom.make<ReadonlyArray<FetchedMachineCatalog>>([]).pipe(
  Atom.keepAlive,
);
const fetchedSnapshotsAtom = Atom.make<ReadonlyArray<FetchedWorkspaceSnapshot>>([]).pipe(
  Atom.keepAlive,
);
const mergedConfigAtom = Atom.make((get) => {
  const config = get(base.configValueAtom);
  return config === null
    ? null
    : withFetchedWorkspaceSnapshots(
        withFetchedMachineCatalogs(config, get(fetchedCatalogsAtom)),
        get(fetchedSnapshotsAtom),
      );
});
const mergedProvidersAtom = Atom.make(
  (get) => get(mergedConfigAtom)?.providers ?? EMPTY_SERVER_PROVIDERS,
);
const usageScanSettingsAtom = Atom.make((get) => {
  const settings = get(base.settingsAtom);
  const prices = settings?.usagePriceOverrides ?? {};
  const aliases = settings?.usageModelAliases ?? {};
  return JSON.stringify([
    Object.keys(prices)
      .sort()
      .map((key) => [key, prices[key]]),
    Object.keys(aliases)
      .sort()
      .map((key) => [key, aliases[key]]),
  ]);
});
const updates = createServerUpdateCommands(mergedConfigAtom, scheduler);
export const server = {
  ...base,
  ...updates,
  configValueAtom: mergedConfigAtom,
  providersAtom: mergedProvidersAtom,
  providersValueAtom: mergedProvidersAtom,
  updateOutcome: createSubscriptionAtomFamily(connectionAtomRuntime, {
    label: "server:update-outcome",
    subscribe: (_input: RpcInput<typeof WS_METHODS.subscribeServerLifecycle>) =>
      subscribe(WS_METHODS.subscribeServerLifecycle, {}).pipe(
        Stream.filterMap((event) =>
          event.type === "ready" && event.payload.updateOutcome !== undefined
            ? Result.succeed(event.payload.updateOutcome)
            : Result.failVoid,
        ),
      ),
  }),
  settingsValueAtom: base.settingsAtom,
  mutateProviderInstance: createRpcCommand(connectionAtomRuntime, {
    label: "server:provider-instance",
    tag: WS_METHODS.serverUpdateSettings,
    scheduler,
    concurrency: { mode: "serial", key: () => "server" },
  }),
  databaseStorage: createRpcSubscriptionAtomFamily(connectionAtomRuntime, {
    label: "server-data:server:database-storage",
    tag: WS_METHODS.serverGetDatabaseStorage,
    idleTtlMs: 0,
  }),
  workflowsLive,
  updateSettings: createRpcCommand(connectionAtomRuntime, {
    label: "server-data:server:update-settings",
    tag: WS_METHODS.serverUpdateSettings,
    scheduler: scheduler,
    concurrency: configConcurrency,
  }),
  runStorageCleanup: createRpcCommand(connectionAtomRuntime, {
    label: "server-data:server:run-storage-cleanup",
    tag: WS_METHODS.serverRunStorageCleanup,
    concurrency: { mode: "singleFlight", key: () => "server" },
  }),
  reclaimDatabaseSpace: createRpcCommand(connectionAtomRuntime, {
    label: "server-data:server:reclaim-database-space",
    tag: WS_METHODS.serverReclaimDatabaseSpace,
    concurrency: { mode: "singleFlight", key: () => "server" },
  }),
  storageCleanupReport: createRpcSubscriptionAtomFamily(connectionAtomRuntime, {
    label: "server-data:server:storage-cleanup-report",
    tag: WS_METHODS.serverGetStorageCleanupReport,
    idleTtlMs: 0,
  }),
  providerAuthState: createRpcSubscriptionAtomFamily(connectionAtomRuntime, {
    label: "server-data:provider:auth-state",
    tag: WS_METHODS.providerAuthSubscribe,
    idleTtlMs: 0,
  }),
  startProviderAuth: createRpcCommand(connectionAtomRuntime, {
    label: "server-data:provider:auth-start",
    tag: WS_METHODS.providerAuthStart,
    concurrency: {
      mode: "singleFlight",
      key: (input) => JSON.stringify(input),
    },
  }),
  respondProviderAuth: createRpcCommand(connectionAtomRuntime, {
    label: "server-data:provider:auth-respond",
    tag: WS_METHODS.providerAuthRespond,
  }),
  completeProviderAuth: createRpcCommand(connectionAtomRuntime, {
    label: "server-data:provider:auth-complete",
    tag: WS_METHODS.providerAuthComplete,
  }),
  chatGptReconnectProfile: createRpcCommand(connectionAtomRuntime, {
    label: "server-data:chatgpt:reconnect-profile",
    tag: WS_METHODS.chatGptReconnectProfile,
  }),
  chatGptImportProfile: createRpcCommand(connectionAtomRuntime, {
    label: "server-data:chatgpt:import-profile",
    tag: WS_METHODS.chatGptImportProfile,
  }),
  cancelProviderAuth: createRpcCommand(connectionAtomRuntime, {
    label: "server-data:provider:auth-cancel",
    tag: WS_METHODS.providerAuthCancel,
  }),
  removeProviderAuthMethod: createRpcCommand(connectionAtomRuntime, {
    label: "server-data:provider:auth-remove-method",
    tag: WS_METHODS.providerAuthRemoveMethod,
  }),
  logoutProviderAuth: createRpcCommand(connectionAtomRuntime, {
    label: "server-data:provider:auth-logout",
    tag: WS_METHODS.providerAuthLogout,
  }),
  providerInstallState: createRpcSubscriptionAtomFamily(connectionAtomRuntime, {
    label: "server-data:provider:install-state",
    tag: WS_METHODS.providerInstallSubscribe,
    idleTtlMs: 0,
  }),
  startProviderInstall: createRpcCommand(connectionAtomRuntime, {
    label: "server-data:provider:install-start",
    tag: WS_METHODS.providerInstallStart,
    concurrency: {
      mode: "singleFlight",
      key: (input) => JSON.stringify(input),
    },
  }),
  cancelProviderInstall: createRpcCommand(connectionAtomRuntime, {
    label: "server-data:provider:install-cancel",
    tag: WS_METHODS.providerInstallCancel,
  }),
  removeProviderInstallation: createRpcCommand(connectionAtomRuntime, {
    label: "server-data:provider:install-remove",
    tag: WS_METHODS.providerInstallRemove,
  }),
  traceDiagnostics: createRpcQueryAtomFamily(connectionAtomRuntime, {
    label: "server-data:server:trace-diagnostics",
    tag: WS_METHODS.serverGetTraceDiagnostics,
  }),
  npmRelease: createRpcQueryAtomFamily(connectionAtomRuntime, {
    label: "server-data:server:npm-release",
    tag: WS_METHODS.serverGetNpmRelease,
    staleTimeMs: 60_000,
    refreshIntervalMs: 5 * 60_000,
  }),
  processDiagnostics: createRpcQueryAtomFamily(connectionAtomRuntime, {
    label: "server-data:server:process-diagnostics",
    tag: WS_METHODS.serverGetProcessDiagnostics,
  }),
  processResourceHistory: createRpcQueryAtomFamily(connectionAtomRuntime, {
    label: "server-data:server:process-resource-history",
    tag: WS_METHODS.serverGetProcessResourceHistory,
    staleTimeMs: 5_000,
    refreshIntervalMs: 5_000,
    idleTtlMs: 0,
  }),
  scheduledTaskWebhookDeliveries: createRpcQueryAtomFamily(connectionAtomRuntime, {
    label: "server-data:server:scheduled-task:webhook-deliveries",
    tag: WS_METHODS.scheduledTasksListWebhookDeliveries,
  }),
  scheduledTaskWebhookDelivery: createRpcQueryAtomFamily(connectionAtomRuntime, {
    label: "server-data:server:scheduled-task:webhook-delivery",
    tag: WS_METHODS.scheduledTasksGetWebhookDelivery,
  }),
  workflowRun: createRpcQueryAtomFamily(connectionAtomRuntime, {
    label: "server-data:server:workflows:run",
    tag: WS_METHODS.workflowsGet,
    refreshTrigger: (input) =>
      Atom.make((get) => {
        const snapshot = AsyncResult.getOrElse(get(workflowsLive({})), () => null);
        const run = snapshot?.runs.find((candidate) => candidate.runId === input.runId);
        return run === undefined || run.endedAt === null ? snapshot : run.updatedAt;
      }),
    isFinal: (detail) => detail.run.endedAt !== null,
  }),
  workflowDefinition: createRpcQueryAtomFamily(connectionAtomRuntime, {
    label: "server-data:server:workflows:definition",
    tag: WS_METHODS.workflowsGetDefinition,
    refreshTrigger: () =>
      Atom.make(
        (get) => AsyncResult.getOrElse(get(workflowsLive({})), () => null)?.definition?.revision,
      ),
  }),
  scheduledTasksLive: createRpcSubscriptionAtomFamily(connectionAtomRuntime, {
    label: "server-data:server:scheduled-tasks:live",
    tag: WS_METHODS.scheduledTasksSubscribe,
  }),
  usageSummary: createRpcQueryAtomFamily(connectionAtomRuntime, {
    label: "server:usage-summary",
    tag: WS_METHODS.serverGetUsageSummary,
    staleTimeMs: 60000,
    refreshTrigger: () => usageScanSettingsAtom,
    execute: (input, emit, previous) => {
      const settled = (summary: UsageSummary) =>
        !summary.sources.some((source) => source.refreshing === true);
      const read = request(WS_METHODS.serverGetUsageSummary, input).pipe(
        Effect.filterOrElse(settled, (summary) =>
          emit(summary).pipe(
            Effect.andThen(
              request(WS_METHODS.serverGetUsageSummary, { ...input, awaitRefresh: true }),
            ),
            Effect.catch((error) =>
              Effect.logWarning("Could not refresh slow usage sources.").pipe(
                Effect.annotateLogs({ ...safeErrorLogAttributes(error) }),
                Effect.as(summary),
              ),
            ),
          ),
        ),
      );
      if (Option.isSome(previous)) return read;
      return request(WS_METHODS.serverGetUsageSummary, { ...input, provisional: true }).pipe(
        Effect.matchEffect({
          // The saved answer only speeds things up; without it the plain read still answers.
          onFailure: () => read,
          onSuccess: (saved) =>
            settled(saved) ? Effect.succeed(saved) : emit(saved).pipe(Effect.andThen(read)),
        }),
      );
    },
  }),
  resourceTelemetry: createRpcSubscriptionAtomFamily(connectionAtomRuntime, {
    label: "server:resource-telemetry",
    tag: WS_METHODS.subscribeResourceTelemetry,
    idleTtlMs: 0,
  }),
  resourceTelemetryHistory: createRpcQueryAtomFamily(connectionAtomRuntime, {
    label: "server-data:server:resource-telemetry-history",
    tag: WS_METHODS.serverGetResourceTelemetryHistory,
    staleTimeMs: 5_000,
    refreshIntervalMs: 5_000,
    idleTtlMs: 0,
  }),
  searchAcpRegistry: createRpcQueryAtomFamily(connectionAtomRuntime, {
    label: "server-data:server:acp-registry:search",
    tag: WS_METHODS.serverSearchAcpRegistry,
    staleTimeMs: 5 * 60_000,
  }),
  consumeResetCredit: createRpcCommand(connectionAtomRuntime, {
    label: "server-data:server:consume-reset-credit",
    tag: WS_METHODS.providerConsumeResetCredit,
    concurrency: {
      mode: "singleFlight",
      // Both ids are free-form strings; a delimiter could collide.
      key: (input) => JSON.stringify(input),
    },
  }),
  refreshProviders: createCommand(connectionAtomRuntime, {
    label: "server:refresh-providers",
    concurrency: {
      mode: "singleFlight",
      key: (input: RpcInput<typeof WS_METHODS.serverRefreshProviders>) =>
        JSON.stringify([
          input.instanceId ?? null,
          input.cwd ?? null,
          input.fresh ?? false,
          input.refreshModels ?? false,
          input.modelCatalogOnly ?? false,
        ]),
    },
    execute: Effect.fn("ServerProviders.refresh")(function* (
      input: RpcInput<typeof WS_METHODS.serverRefreshProviders>,
      registry,
    ) {
      const provider = registry
        .get(mergedConfigAtom)
        ?.providers.find((candidate) => candidate.instanceId === input.instanceId);
      const result = yield* request(WS_METHODS.serverRefreshProviders, {
        ...input,
        workspaceSnapshotsOnDemand: true,
        usageLimitsCommand: true,
        providerCatalogsOnDemand: true,
        ...(provider?.catalogDigest !== undefined &&
        provider.loadedCatalogDigest !== provider.catalogDigest
          ? { machineCatalog: true }
          : {}),
      });
      if (input.instanceId !== undefined && input.cwd !== undefined) {
        const instanceId = input.instanceId;
        const refreshed = result.providers.find((candidate) => candidate.instanceId === instanceId);
        if (refreshed?.catalogDigest !== undefined) {
          const catalog = {
            instanceId,
            digest: refreshed.catalogDigest,
            slashCommands: refreshed.slashCommands,
            skills: refreshed.skills,
          };
          registry.update(fetchedCatalogsAtom, (current) => [
            ...current.filter((entry) => entry.instanceId !== instanceId),
            catalog,
          ]);
        }
        registry.update(fetchedSnapshotsAtom, (current) =>
          recordFetchedWorkspaceSnapshot(
            current,
            { instanceId, cwd: input.cwd!, fresh: input.fresh === true },
            result.providers,
            provider,
          ),
        );
      }
      return result;
    }),
  }),
  updateProvider: createRpcCommand(connectionAtomRuntime, {
    label: "server-data:server:update-provider",
    tag: WS_METHODS.serverUpdateProvider,
  }),
  stageServerUpdate: createRpcCommand(connectionAtomRuntime, {
    label: "server-data:server:stage-update",
    tag: WS_METHODS.serverUpdateServer,
  }),
  upsertKeybinding: createRpcCommand(connectionAtomRuntime, {
    label: "server-data:server:upsert-keybinding",
    tag: WS_METHODS.serverUpsertKeybinding,
    scheduler: scheduler,
    concurrency: configConcurrency,
  }),
  removeKeybinding: createRpcCommand(connectionAtomRuntime, {
    label: "server-data:server:remove-keybinding",
    tag: WS_METHODS.serverRemoveKeybinding,
    scheduler: scheduler,
    concurrency: configConcurrency,
  }),
  prepareAcpRegistryAgent: createRpcCommand(connectionAtomRuntime, {
    label: "server-data:server:acp-registry:prepare",
    tag: WS_METHODS.serverPrepareAcpRegistryAgent,
    concurrency: {
      mode: "singleFlight",
      key: (input) => `${input.agentId}`,
    },
  }),
  uninstallAcpRegistryManagedBinary: createRpcCommand(connectionAtomRuntime, {
    label: "server-data:server:acp-registry:uninstall-managed-binary",
    tag: WS_METHODS.serverUninstallAcpRegistryManagedBinary,
    concurrency: {
      mode: "singleFlight",
      key: (input) => `${input.agentId}`,
    },
  }),
  acceptAcpRegistryUrlAuth: createRpcCommand(connectionAtomRuntime, {
    label: "server-data:server:acp-registry:accept-url-auth",
    tag: WS_METHODS.serverAcceptAcpRegistryUrlAuth,
    concurrency: {
      mode: "singleFlight",
      key: (input) => `${input.instanceId}:${input.elicitationId}`,
    },
  }),
  listAcpRegistrySessions: createRpcCommand(connectionAtomRuntime, {
    label: "server-data:server:acp-registry:list-sessions",
    tag: WS_METHODS.serverListAcpRegistrySessions,
    concurrency: {
      mode: "singleFlight",
      key: (input) => `${input.instanceId}:${input.projectId}:${input.cursor ?? "first"}`,
    },
  }),
  importAcpRegistrySession: createRpcCommand(connectionAtomRuntime, {
    label: "server-data:server:acp-registry:import-session",
    tag: WS_METHODS.serverImportAcpRegistrySession,
    concurrency: {
      mode: "singleFlight",
      key: (input) => `${input.instanceId}:${input.projectId}:${input.sessionId}`,
    },
  }),
  deleteAcpRegistrySession: createRpcCommand(connectionAtomRuntime, {
    label: "server-data:server:acp-registry:delete-session",
    tag: WS_METHODS.serverDeleteAcpRegistrySession,
    concurrency: {
      mode: "singleFlight",
      key: (input) => `${input.instanceId}:${input.projectId}:${input.sessionId}`,
    },
  }),
  listAcpRegistryProviders: createRpcCommand(connectionAtomRuntime, {
    label: "server-data:server:acp-registry:list-providers",
    tag: WS_METHODS.serverListAcpRegistryProviders,
    concurrency: {
      mode: "singleFlight",
      key: (input) => `${input.instanceId}:${input.projectId}`,
    },
  }),
  setAcpRegistryProvider: createRpcCommand(connectionAtomRuntime, {
    label: "server-data:server:acp-registry:set-provider",
    tag: WS_METHODS.serverSetAcpRegistryProvider,
    concurrency: {
      mode: "singleFlight",
      key: (input) => `${input.instanceId}:${input.projectId}:${input.providerId}`,
    },
  }),
  disableAcpRegistryProvider: createRpcCommand(connectionAtomRuntime, {
    label: "server-data:server:acp-registry:disable-provider",
    tag: WS_METHODS.serverDisableAcpRegistryProvider,
    concurrency: {
      mode: "singleFlight",
      key: (input) => `${input.instanceId}:${input.projectId}:${input.providerId}`,
    },
  }),
  logoutAcpRegistry: createRpcCommand(connectionAtomRuntime, {
    label: "server-data:server:acp-registry:logout",
    tag: WS_METHODS.serverLogoutAcpRegistry,
    concurrency: {
      mode: "singleFlight",
      key: (input) => `${input.instanceId}`,
    },
  }),
  signalProcess: createRpcCommand(connectionAtomRuntime, {
    label: "server-data:server:signal-process",
    tag: WS_METHODS.serverSignalProcess,
  }),
  upsertScheduledTask: createRpcCommand(connectionAtomRuntime, {
    label: "server-data:server:scheduled-task:upsert",
    tag: WS_METHODS.scheduledTasksUpsert,
    scheduler: scheduler,
    concurrency: configConcurrency,
  }),
  setScheduledTaskEnabled: createRpcCommand(connectionAtomRuntime, {
    label: "server-data:server:scheduled-task:set-enabled",
    tag: WS_METHODS.scheduledTasksSetEnabled,
    scheduler: scheduler,
    concurrency: configConcurrency,
  }),
  deleteScheduledTask: createRpcCommand(connectionAtomRuntime, {
    label: "server-data:server:scheduled-task:delete",
    tag: WS_METHODS.scheduledTasksDelete,
    scheduler: scheduler,
    concurrency: configConcurrency,
  }),
  runScheduledTaskNow: createRpcCommand(connectionAtomRuntime, {
    label: "server-data:server:scheduled-task:run-now",
    tag: WS_METHODS.scheduledTasksRunNow,
  }),
  rotateScheduledTaskWebhookToken: createRpcCommand(connectionAtomRuntime, {
    label: "server-data:server:scheduled-task:rotate-webhook-token",
    tag: WS_METHODS.scheduledTasksRotateWebhookToken,
    scheduler: scheduler,
    concurrency: configConcurrency,
  }),
  answerWorkflowQuestion: createRpcCommand(connectionAtomRuntime, {
    label: "server-data:server:workflows:answer",
    tag: WS_METHODS.workflowsAnswer,
    concurrency: {
      mode: "singleFlight",
      key: (input) => JSON.stringify([input.runId, input.name]),
    },
  }),
  resumeWorkflowRun: createRpcCommand(connectionAtomRuntime, {
    label: "server-data:server:workflows:resume",
    tag: WS_METHODS.workflowsResume,
    concurrency: workflowRunConcurrency,
  }),
  cancelWorkflowRun: createRpcCommand(connectionAtomRuntime, {
    label: "server-data:server:workflows:cancel",
    tag: WS_METHODS.workflowsCancel,
    concurrency: workflowRunConcurrency,
  }),
  saveWorkflowDefinition: createRpcCommand(connectionAtomRuntime, {
    label: "server-data:server:workflows:save-definition",
    tag: WS_METHODS.workflowsSaveDefinition,
    scheduler: workflowDefinitionScheduler,
    concurrency: workflowDefinitionConcurrency,
  }),
  deleteWorkflowDefinition: createRpcCommand(connectionAtomRuntime, {
    label: "server-data:server:workflows:delete-definition",
    tag: WS_METHODS.workflowsDeleteDefinition,
    scheduler: workflowDefinitionScheduler,
    concurrency: workflowDefinitionConcurrency,
  }),
  answerSecretRequest: createRpcCommand(connectionAtomRuntime, {
    label: "server-data:server:secrets:answer-request",
    tag: WS_METHODS.secretsAnswerRequest,
    concurrency: {
      mode: "singleFlight",
      key: (input) => JSON.stringify([input.threadId, input.turnItemId]),
    },
  }),
  answerFeedbackRequest: createRpcCommand(connectionAtomRuntime, {
    label: "server-data:server:agent-feedback:answer-request",
    tag: WS_METHODS.agentFeedbackAnswerRequest,
    concurrency: {
      mode: "singleFlight",
      key: (input) => JSON.stringify([input.threadId, input.turnItemId]),
    },
  }),
  refreshUsageRates: createRpcCommand(connectionAtomRuntime, {
    label: "server-data:server:refresh-usage-rates",
    tag: WS_METHODS.serverRefreshUsageRates,
    concurrency: {
      mode: "singleFlight",
      key: () => "server",
    },
  }),
  checkOtlpEndpoint: createRpcCommand(connectionAtomRuntime, {
    label: "server-data:server:check-otlp-endpoint",
    tag: WS_METHODS.serverCheckOtlpEndpoint,
  }),
  checkSecretSource: createRpcCommand(connectionAtomRuntime, {
    label: "server-data:server:check-secret-source",
    tag: WS_METHODS.serverCheckSecretSource,
  }),
  listTextGeneratorModels: createRpcCommand(connectionAtomRuntime, {
    label: "server-data:server:list-text-generator-models",
    tag: WS_METHODS.serverListTextGeneratorModels,
  }),
  retryResourceTelemetry: createRpcCommand(connectionAtomRuntime, {
    label: "server-data:server:retry-resource-telemetry",
    tag: WS_METHODS.serverRetryResourceTelemetry,
    concurrency: {
      mode: "singleFlight",
      key: () => "server",
    },
  }),
};
export const serverConfigAtom = server.configValueAtom;
export const serverSettingsAtom = Atom.make(
  (get) => get(serverConfigAtom)?.settings ?? DEFAULT_SERVER_SETTINGS,
);
export const serverProvidersAtom = Atom.make(
  (get): ReadonlyArray<ServerProvider> => get(serverConfigAtom)?.providers ?? [],
);
export const serverWelcomeAtom = server.welcomeAtom;
const serverKeybindingsAtom = Atom.make((get) =>
  mergeWithDefaultKeybindings(get(serverConfigAtom)?.keybindings ?? []),
);
const serverEnvironmentThemesAtom = Atom.make((get) => {
  const config = get(serverConfigAtom);
  if (config === null) return null;
  return (
    config.environmentThemes ??
    (config.environment.capabilities.environmentThemes === true ? null : [])
  );
});
export const providersIgnoringCheckedAtAtom = Atom.make((get) =>
  reuseProvidersIgnoringCheckedAt(
    Option.getOrNull(get.self<ReadonlyArray<ServerProvider>>()),
    get(serverProvidersAtom),
  ),
);
export const serverConfigEventAtom = base.configEventAtom;
export const themeServerEnvironmentThemesAtom = serverEnvironmentThemesAtom;
export const primaryServerKeybindingsAtom = serverKeybindingsAtom;
export function useServerConfig() {
  return useAtomValue(serverConfigAtom);
}
export function useServerConfigState() {
  return useAtomValue(base.configProjectionAtom);
}
export function readServerConfig() {
  return appAtomRegistry.get(serverConfigAtom);
}
export function useServerSettings() {
  return useAtomValue(serverSettingsAtom);
}
export function useServerProviders() {
  return useAtomValue(serverProvidersAtom);
}
