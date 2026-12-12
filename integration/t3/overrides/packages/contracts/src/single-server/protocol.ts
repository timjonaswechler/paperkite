import * as NativeRpc from "../rpc.ts";
import * as NativeBackground from "../background.ts";
import * as Struct from "effect/Struct";
import { strictStruct } from "./strictStruct.ts";
import * as RpcGroup from "effect/rpc/RpcGroup";
import { WS_METHODS } from "../rpc.ts";
export { WS_METHODS, PaperkiteRpcClientSignals, RpcFeatureAvailability } from "../rpc.ts";
import {
  OrchestrationV2SearchThreadError,
  OrchestrationV2SearchThreadInput,
  OrchestrationV2SearchThreadResult,
  OrchestrationV2SearchThreadsInput,
  OrchestrationV2SearchThreadsResult,
} from "./orchestration.ts";
import * as Schema from "effect/Schema";
import * as Rpc from "effect/rpc/Rpc";
import { EnvironmentAuthorizationError } from "../auth.ts";
import { KeybindingsConfigError } from "../keybindings.ts";
import { OrchestrationSearchThreadsError } from "../threadSearch.ts";
import {
  ORCHESTRATION_V2_WS_METHODS,
  OrchestrationGetWorkflowScriptError,
  OrchestrationV2GetNativeChildWorkError,
  OrchestrationV2StopWorkflowError,
  OrchestrationV2ForceStopThreadError,
  OrchestrationV2DispatchCommandError,
  OrchestrationV2GetShellSnapshotError,
  OrchestrationV2CommandOutputError,
  OrchestrationV2GetThreadProjectionError,
  OrchestrationV2RpcSchemas,
  OrchestrationV2ThreadLaunchError,
} from "./orchestration.ts";
import { ServerConfigStreamEvent, ServerConfig, ServerLifecycleStreamEvent } from "./server.ts";
import { ServerSettings, ServerSettingsError } from "../settings.ts";
import { ProviderInstanceMutation } from "../providerInstance.ts";
import { ClientServerSettingsPatch } from "./settings.ts";
import {
  WorkflowRequestError,
  WorkflowRunDetail,
  WorkflowRunGetInput,
  WorkflowRunsSnapshot,
  WorkflowRunsSubscribeInput,
} from "./workflow.ts";

export const BackgroundScope = Schema.Union([
  NativeBackground.BackgroundScope.members[0],
  NativeBackground.BackgroundScope.members[1],
  NativeBackground.BackgroundScope.members[4],
  NativeBackground.BackgroundScope.members[5],
]);
export type BackgroundScope = typeof BackgroundScope.Type;

export const ClientActivityReportInput = NativeBackground.ClientActivityReportInput.mapFields(
  (fields) => ({
    ...Struct.omit(fields, ["environmentId"]),
    scopes: Schema.Array(BackgroundScope),
  }),
).pipe(strictStruct);
export type ClientActivityReportInput = typeof ClientActivityReportInput.Type;

export const WsServerGetConfigRpc = Rpc.make(WS_METHODS.serverGetConfig, {
  payload: Schema.Struct({}),
  success: ServerConfig,
  error: Schema.Union([KeybindingsConfigError, ServerSettingsError, EnvironmentAuthorizationError]),
});

const WsServerUpdateSettingsRpc = Rpc.make(WS_METHODS.serverUpdateSettings, {
  payload: Schema.Struct({
    patch: ClientServerSettingsPatch,
    providerInstanceMutation: Schema.optionalKey(ProviderInstanceMutation),
  }),
  success: ServerSettings,
  error: Schema.Union([ServerSettingsError, EnvironmentAuthorizationError]),
});

export const WsServerReportClientActivityRpc = Rpc.make(WS_METHODS.serverReportClientActivity, {
  payload: ClientActivityReportInput,
  error: EnvironmentAuthorizationError,
});

export const WsOrchestrationV2DispatchCommandRpc = Rpc.make(
  ORCHESTRATION_V2_WS_METHODS.dispatchCommand,
  {
    payload: OrchestrationV2RpcSchemas.dispatchCommand.input,
    success: OrchestrationV2RpcSchemas.dispatchCommand.output,
    error: Schema.Union([OrchestrationV2DispatchCommandError, EnvironmentAuthorizationError]),
  },
);

export const WsOrchestrationV2SearchThreadRpc = Rpc.make(ORCHESTRATION_V2_WS_METHODS.searchThread, {
  payload: OrchestrationV2SearchThreadInput,
  success: OrchestrationV2SearchThreadResult,
  error: Schema.Union([OrchestrationV2SearchThreadError, EnvironmentAuthorizationError]),
});

export const WsOrchestrationV2SearchThreadStreamRpc = Rpc.make(
  ORCHESTRATION_V2_WS_METHODS.searchThreadStream,
  {
    payload: OrchestrationV2SearchThreadInput,
    success: OrchestrationV2SearchThreadResult,
    error: Schema.Union([OrchestrationV2SearchThreadError, EnvironmentAuthorizationError]),
    stream: true,
  },
);

export const WsOrchestrationV2SearchThreadsRpc = Rpc.make(
  ORCHESTRATION_V2_WS_METHODS.searchThreads,
  {
    payload: OrchestrationV2SearchThreadsInput,
    success: OrchestrationV2SearchThreadsResult,
    error: Schema.Union([OrchestrationSearchThreadsError, EnvironmentAuthorizationError]),
  },
);

export const WsOrchestrationV2GetArchivedShellSnapshotRpc = Rpc.make(
  ORCHESTRATION_V2_WS_METHODS.getArchivedShellSnapshot,
  {
    payload: OrchestrationV2RpcSchemas.getArchivedShellSnapshot.input,
    success: OrchestrationV2RpcSchemas.getArchivedShellSnapshot.output,
    error: Schema.Union([OrchestrationV2GetShellSnapshotError, EnvironmentAuthorizationError]),
  },
);

export const WsOrchestrationV2GetThreadFamilyRpc = Rpc.make(
  ORCHESTRATION_V2_WS_METHODS.getThreadFamily,
  {
    payload: OrchestrationV2RpcSchemas.getThreadFamily.input,
    success: OrchestrationV2RpcSchemas.getThreadFamily.output,
    error: Schema.Union([OrchestrationV2GetShellSnapshotError, EnvironmentAuthorizationError]),
  },
);

export const WsOrchestrationV2GetThreadTitlesRpc = Rpc.make(
  ORCHESTRATION_V2_WS_METHODS.getThreadTitles,
  {
    payload: OrchestrationV2RpcSchemas.getThreadTitles.input,
    success: OrchestrationV2RpcSchemas.getThreadTitles.output,
    error: Schema.Union([OrchestrationV2GetShellSnapshotError, EnvironmentAuthorizationError]),
  },
);

export const WsOrchestrationV2GetThreadLinkMetadataRpc = Rpc.make(
  ORCHESTRATION_V2_WS_METHODS.getThreadLinkMetadata,
  {
    payload: OrchestrationV2RpcSchemas.getThreadLinkMetadata.input,
    success: OrchestrationV2RpcSchemas.getThreadLinkMetadata.output,
    error: Schema.Union([OrchestrationV2GetShellSnapshotError, EnvironmentAuthorizationError]),
  },
);

export const WsOrchestrationV2GetOlderSettledThreadsRpc = Rpc.make(
  ORCHESTRATION_V2_WS_METHODS.getOlderSettledThreads,
  {
    payload: OrchestrationV2RpcSchemas.getOlderSettledThreads.input,
    success: OrchestrationV2RpcSchemas.getOlderSettledThreads.output,
    error: Schema.Union([OrchestrationV2GetShellSnapshotError, EnvironmentAuthorizationError]),
  },
);

export const WsOrchestrationV2GetThreadProjectionRpc = Rpc.make(
  ORCHESTRATION_V2_WS_METHODS.getThreadProjection,
  {
    payload: OrchestrationV2RpcSchemas.getThreadProjection.input,
    success: OrchestrationV2RpcSchemas.getThreadProjection.output,
    error: Schema.Union([OrchestrationV2GetThreadProjectionError, EnvironmentAuthorizationError]),
  },
);

export const WsOrchestrationV2StopWorkflowRpc = Rpc.make(ORCHESTRATION_V2_WS_METHODS.stopWorkflow, {
  payload: OrchestrationV2RpcSchemas.stopWorkflow.input,
  success: OrchestrationV2RpcSchemas.stopWorkflow.output,
  error: Schema.Union([OrchestrationV2StopWorkflowError, EnvironmentAuthorizationError]),
});

export const WsOrchestrationV2ForceStopThreadRpc = Rpc.make(
  ORCHESTRATION_V2_WS_METHODS.forceStopThread,
  {
    payload: OrchestrationV2RpcSchemas.forceStopThread.input,
    success: OrchestrationV2RpcSchemas.forceStopThread.output,
    error: Schema.Union([OrchestrationV2ForceStopThreadError, EnvironmentAuthorizationError]),
  },
);

export const WsOrchestrationV2GetWorkflowScriptRpc = Rpc.make(
  ORCHESTRATION_V2_WS_METHODS.getWorkflowScript,
  {
    payload: OrchestrationV2RpcSchemas.getWorkflowScript.input,
    success: OrchestrationV2RpcSchemas.getWorkflowScript.output,
    error: Schema.Union([OrchestrationGetWorkflowScriptError, EnvironmentAuthorizationError]),
  },
);

export const WsOrchestrationV2GetNativeChildWorkRpc = Rpc.make(
  ORCHESTRATION_V2_WS_METHODS.getNativeChildWork,
  {
    payload: OrchestrationV2RpcSchemas.getNativeChildWork.input,
    success: OrchestrationV2RpcSchemas.getNativeChildWork.output,
    error: Schema.Union([OrchestrationV2GetNativeChildWorkError, EnvironmentAuthorizationError]),
  },
);

export const WsOrchestrationV2GetTurnItemRpc = Rpc.make(ORCHESTRATION_V2_WS_METHODS.getTurnItem, {
  payload: OrchestrationV2RpcSchemas.getTurnItem.input,
  success: OrchestrationV2RpcSchemas.getTurnItem.output,
  error: Schema.Union([OrchestrationV2GetThreadProjectionError, EnvironmentAuthorizationError]),
});

export const WsOrchestrationV2LaunchThreadRpc = Rpc.make(ORCHESTRATION_V2_WS_METHODS.launchThread, {
  payload: OrchestrationV2RpcSchemas.launchThread.input,
  success: OrchestrationV2RpcSchemas.launchThread.output,
  error: Schema.Union([OrchestrationV2ThreadLaunchError, EnvironmentAuthorizationError]),
});

export const WsOrchestrationV2SubscribeShellRpc = Rpc.make(
  ORCHESTRATION_V2_WS_METHODS.subscribeShell,
  {
    payload: OrchestrationV2RpcSchemas.subscribeShell.input,
    success: OrchestrationV2RpcSchemas.subscribeShell.output,
    error: Schema.Union([OrchestrationV2GetShellSnapshotError, EnvironmentAuthorizationError]),
    stream: true,
  },
);

export const WsOrchestrationV2SubscribeThreadRpc = Rpc.make(
  ORCHESTRATION_V2_WS_METHODS.subscribeThread,
  {
    payload: OrchestrationV2RpcSchemas.subscribeThread.input,
    success: OrchestrationV2RpcSchemas.subscribeThread.output,
    error: Schema.Union([OrchestrationV2GetThreadProjectionError, EnvironmentAuthorizationError]),
    stream: true,
  },
);

export const WsOrchestrationV2SubscribeCommandOutputRpc = Rpc.make(
  ORCHESTRATION_V2_WS_METHODS.subscribeCommandOutput,
  {
    payload: OrchestrationV2RpcSchemas.subscribeCommandOutput.input,
    success: OrchestrationV2RpcSchemas.subscribeCommandOutput.output,
    error: Schema.Union([OrchestrationV2CommandOutputError, EnvironmentAuthorizationError]),
    stream: true,
  },
);

export const WsOrchestrationV2SubscribePromptSuggestionRpc = Rpc.make(
  ORCHESTRATION_V2_WS_METHODS.subscribePromptSuggestion,
  {
    payload: OrchestrationV2RpcSchemas.subscribePromptSuggestion.input,
    success: OrchestrationV2RpcSchemas.subscribePromptSuggestion.output,
    error: EnvironmentAuthorizationError,
    stream: true,
  },
);

export const WsSubscribeServerConfigRpc = Rpc.make(WS_METHODS.subscribeServerConfig, {
  payload: Schema.Struct({
    /** Opt-in protects older clients that reject unknown theme event types. */
    environmentThemes: Schema.optional(Schema.Boolean),
    usageLimitSources: Schema.optional(Schema.Boolean),
    /** Advertise client handling before the server offers /usage-limits, or older clients send it as a prompt. */
    usageLimitsCommand: Schema.optional(Schema.Boolean),
    /** Omit per-cwd provider snapshots; the client fetches its cwd through `server.refreshProviders`. */
    workspaceSnapshotsOnDemand: Schema.optional(Schema.Boolean),
    /** With on-demand snapshots, also omit machine slash commands and skills a cwd snapshot replaces. */
    providerCatalogsOnDemand: Schema.optional(Schema.Boolean),
    /**
     * With on-demand catalogs, send a `catalogDigest` in place of the machine slash command names
     * and skills. The client keeps the lists it holds and loads new ones with a cwd snapshot.
     */
    providerCatalogDigests: Schema.optional(Schema.Boolean),
    /** Send provider changes as `providerStatusDeltas`; older clients reject the event type. */
    providerStatusDeltas: Schema.optional(Schema.Boolean),
  }),
  success: ServerConfigStreamEvent,
  error: Schema.Union([KeybindingsConfigError, ServerSettingsError, EnvironmentAuthorizationError]),
  stream: true,
});

export const WsSubscribeServerLifecycleRpc = Rpc.make(WS_METHODS.subscribeServerLifecycle, {
  payload: Schema.Struct({}),
  success: ServerLifecycleStreamEvent,
  error: EnvironmentAuthorizationError,
  stream: true,
});

export const WsWorkflowsSubscribeRpc = Rpc.make(WS_METHODS.workflowsSubscribe, {
  payload: WorkflowRunsSubscribeInput,
  success: WorkflowRunsSnapshot,
  error: EnvironmentAuthorizationError,
  stream: true,
});

export const WsWorkflowsGetRpc = Rpc.make(WS_METHODS.workflowsGet, {
  payload: WorkflowRunGetInput,
  success: WorkflowRunDetail,
  error: Schema.Union([WorkflowRequestError, EnvironmentAuthorizationError]),
});

export const WsRpcGroup = NativeRpc.PaperkiteWsRpcGroup.omit(
  WS_METHODS.serverCommitDesktopUpdate,
  WS_METHODS.chatGptHandoffSubscribe,
  WS_METHODS.serverUpdateSettings,
  WS_METHODS.serverGetConfig,
  WS_METHODS.serverReportClientActivity,
  ORCHESTRATION_V2_WS_METHODS.dispatchCommand,
  ORCHESTRATION_V2_WS_METHODS.searchThread,
  ORCHESTRATION_V2_WS_METHODS.searchThreadStream,
  ORCHESTRATION_V2_WS_METHODS.searchThreads,
  ORCHESTRATION_V2_WS_METHODS.getArchivedShellSnapshot,
  ORCHESTRATION_V2_WS_METHODS.getThreadFamily,
  ORCHESTRATION_V2_WS_METHODS.getThreadTitles,
  ORCHESTRATION_V2_WS_METHODS.getThreadLinkMetadata,
  ORCHESTRATION_V2_WS_METHODS.getOlderSettledThreads,
  ORCHESTRATION_V2_WS_METHODS.getThreadProjection,
  ORCHESTRATION_V2_WS_METHODS.stopWorkflow,
  ORCHESTRATION_V2_WS_METHODS.forceStopThread,
  ORCHESTRATION_V2_WS_METHODS.getWorkflowScript,
  ORCHESTRATION_V2_WS_METHODS.getNativeChildWork,
  ORCHESTRATION_V2_WS_METHODS.getTurnItem,
  ORCHESTRATION_V2_WS_METHODS.launchThread,
  ORCHESTRATION_V2_WS_METHODS.subscribeShell,
  ORCHESTRATION_V2_WS_METHODS.subscribeThread,
  ORCHESTRATION_V2_WS_METHODS.subscribeCommandOutput,
  ORCHESTRATION_V2_WS_METHODS.subscribePromptSuggestion,
  WS_METHODS.subscribeServerConfig,
  WS_METHODS.subscribeServerLifecycle,
  WS_METHODS.workflowsSubscribe,
  WS_METHODS.workflowsGet,
).merge(
  RpcGroup.make(
    WsServerGetConfigRpc,
    WsServerUpdateSettingsRpc,
    WsServerReportClientActivityRpc,
    WsOrchestrationV2DispatchCommandRpc,
    WsOrchestrationV2SearchThreadRpc,
    WsOrchestrationV2SearchThreadStreamRpc,
    WsOrchestrationV2SearchThreadsRpc,
    WsOrchestrationV2GetArchivedShellSnapshotRpc,
    WsOrchestrationV2GetThreadFamilyRpc,
    WsOrchestrationV2GetThreadTitlesRpc,
    WsOrchestrationV2GetThreadLinkMetadataRpc,
    WsOrchestrationV2GetOlderSettledThreadsRpc,
    WsOrchestrationV2GetThreadProjectionRpc,
    WsOrchestrationV2StopWorkflowRpc,
    WsOrchestrationV2ForceStopThreadRpc,
    WsOrchestrationV2GetWorkflowScriptRpc,
    WsOrchestrationV2GetNativeChildWorkRpc,
    WsOrchestrationV2GetTurnItemRpc,
    WsOrchestrationV2SubscribeShellRpc,
    WsOrchestrationV2SubscribeThreadRpc,
    WsOrchestrationV2SubscribeCommandOutputRpc,
    WsOrchestrationV2SubscribePromptSuggestionRpc,
    WsSubscribeServerConfigRpc,
    WsSubscribeServerLifecycleRpc,
    WsWorkflowsSubscribeRpc,
    WsWorkflowsGetRpc,
  ).middleware(NativeRpc.PaperkiteRpcClientSignals),
  RpcGroup.make(WsOrchestrationV2LaunchThreadRpc)
    .middleware(NativeRpc.RpcFeatureAvailability)
    .middleware(NativeRpc.PaperkiteRpcClientSignals),
);
