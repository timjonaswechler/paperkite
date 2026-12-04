import * as Native from "../orchestrationV2.ts";
import * as Struct from "effect/Struct";
import { strictStruct } from "./strictStruct.ts";
import { OrchestrationMessageContext } from "./composerContext.ts";
import { withRecordIdTable } from "../orchestrationV2IdTable.ts";
import * as DateTime from "effect/DateTime";
import * as Schema from "effect/Schema";
import * as SchemaGetter from "effect/SchemaGetter";
import * as SchemaTransformation from "effect/SchemaTransformation";
import {
  MessageId,
  ForwardCompatibleUnion,
  ForwardCompatibleUnionArray,
  hasUnknownUnionTag,
  isUnknownUnionMember,
  NonNegativeInt,
  ScheduledTaskId,
  ThreadId,
  TrimmedNonEmptyString,
} from "../baseSchemas.ts";
import { ChatAttachment } from "../chatAttachment.ts";
import {
  OrchestrationGetFullThreadDiffInput,
  OrchestrationGetFullThreadDiffResult,
  OrchestrationGetTurnDiffInput,
  OrchestrationGetTurnDiffResult,
} from "../checkpointDiff.ts";

export {
  OrchestrationV2LinkOrigin,
  linkOriginIsFenced,
  OrchestrationV2Actor,
  OrchestrationV2CreationSource,
  OrchestrationV2ThreadHistoryOrigin,
  OrchestrationV2NativeRefStrength,
  OrchestrationV2ProviderRef,
  OrchestrationV2AppThreadLineage,
  isListedThreadLineage,
  OrchestrationV2ContextTransferType,
  OrchestrationV2ContextSourcePoint,
  OrchestrationV2ThreadForkSourcePoint,
  OrchestrationV2ContextTransferResolution,
  OrchestrationV2ProviderTurnTokenUsage,
  OrchestrationV2ContextTransfer,
  OrchestrationV2SessionCapabilities,
  OrchestrationV2ThreadCapabilities,
  OrchestrationV2TurnCapabilities,
  OrchestrationV2StreamingCapabilities,
  OrchestrationV2ToolCapabilities,
  OrchestrationV2ApprovalCapabilities,
  OrchestrationV2PlanningCapabilities,
  OrchestrationV2SubagentCapabilities,
  OrchestrationV2ContextCapabilities,
  OrchestrationV2CheckpointCapabilities,
  OrchestrationV2RuntimePolicyCapabilities,
  OrchestrationV2IdentityCapabilities,
  OrchestrationV2ProviderCapabilities,
  OrchestrationV2LimitRecovery,
  OrchestrationV2LimitRecoveryUpdate,
  OrchestrationV2ThreadOpens,
  IDLE_COMPACTION_TEXT,
  isCompactionCommandMessage,
  parseGoalCommand,
  idleCompactionOf,
  OrchestrationV2RunStatus,
  OrchestrationV2DelegatedCompletionTaskDeliveryState,
  OrchestrationV2DelegatedCompletionTaskDelivery,
  OrchestrationV2DelegatedCompletionDelivery,
  OrchestrationV2DelegatedCompletionCohort,
  OrchestrationV2RestartCancelledBackgroundWork,
  OrchestrationV2RunBackgroundWorkCancelled,
  OrchestrationV2ThreadLaunchWorkspaceStrategy,
  ORCHESTRATION_V2_WORKSPACE_PREPARATION_FAILURE_CODE,
  OrchestrationV2RunOutput,
  OrchestrationV2Run,
  OrchestrationV2RunOutputSubmitted,
  orchestrationV2RunWorkStartedAt,
  OrchestrationV2RunAttempt,
  OrchestrationV2ExecutionNode,
  OrchestrationV2WorkflowPhase,
  OrchestrationV2WorkflowAgent,
  OrchestrationV2WorkflowRunHandles,
  OrchestrationV2SubagentWorkflow,
  isOrchestrationV2WorkActive,
  OrchestrationV2CheckpointScope,
  OrchestrationV2ProviderSession,
  OrchestrationV2ProviderSessionDetached,
  OrchestrationV2PendingBackgroundTask,
  OrchestrationV2ProviderThreadNativeMetadata,
  OrchestrationV2ProviderGoalStatus,
  OrchestrationV2ProviderGoal,
  OrchestrationV2ProviderThread,
  OrchestrationV2HistoricalMessage,
  OrchestrationV2ContextHandoff,
  OrchestrationV2ProviderTurn,
  isDeliveredProviderTurn,
  latestProviderTurnForAttempt,
  isQueuedProviderThreadPlaceholder,
  OrchestrationV2RuntimeRequest,
  OrchestrationV2NotificationSource,
  OrchestrationV2Notification,
  OrchestrationV2IdleCompaction,
  OrchestrationV2PlanStep,
  OrchestrationV2UserInputQuestion,
  OrchestrationV2PlanArtifact,
  OrchestrationV2CheckpointFileSummary,
  OrchestrationV2CheckpointFileTotals,
  OrchestrationV2Checkpoint,
  repositoryRewindCheckpoint,
  OrchestrationV2CheckpointRollbackRequest,
  OrchestrationV2CheckpointUnavailableError,
  OrchestrationV2TurnItemStatus,
  OrchestrationV2FileChangeDetail,
  OrchestrationV2ProviderFailureClass,
  OrchestrationV2ProviderFailure,
  OrchestrationV2ProviderRetry,
  OrchestrationV2UserMessageInputIntent,
  OrchestrationV2ModelSwitch,
  OrchestrationV2FileSearchResult,
  OrchestrationV2WebSearchResult,
  OrchestrationV2SecretRequestStatus,
  OrchestrationV2SecretRequestDelivery,
  OrchestrationV2SecretRequestField,
  OrchestrationV2ShellThreadStatus,
  OrchestrationV2PendingRuntimeRequestSummary,
  OrchestrationV2OlderSettledCount,
  OrchestrationV2OlderSettledThreads,
  OrchestrationV2ShellResumable,
  OrchestrationV2RunJson,
  OrchestrationV2RunAttemptJson,
  OrchestrationV2ExecutionNodeJson,
  OrchestrationV2CheckpointScopeJson,
  OrchestrationV2ProviderSessionJson,
  OrchestrationV2ProviderSessionDetachedJson,
  OrchestrationV2ProviderThreadJson,
  OrchestrationV2ContextHandoffJson,
  OrchestrationV2ContextTransferJson,
  OrchestrationV2ProviderTurnJson,
  OrchestrationV2RuntimeRequestJson,
  OrchestrationV2CheckpointJson,
  OrchestrationV2CheckpointRollbackRequestJson,
  OrchestrationV2PendingRuntimeRequestSummaryJson,
  ORCHESTRATION_V2_WS_METHODS,
  OrchestrationV2SubscribeCommandOutputInput,
  OrchestrationV2CommandOutputFrame,
  OrchestrationV2CommandOutputError,
  OrchestrationV2SubscribePromptSuggestionInput,
  OrchestrationV2PromptSuggestion,
  OrchestrationV2DispatchCommandResult,
  OrchestrationV2GetThreadProjectionInput,
  OrchestrationV2SubscribeShellInput,
  OrchestrationV2GetThreadFamilyInput,
  OrchestrationV2GetThreadTitlesInput,
  OrchestrationV2ThreadTitles,
  OrchestrationV2ThreadLinkMetadata,
  OrchestrationV2GetWorktreeThreadIdsInput,
  OrchestrationV2SearchThreadsInput,
  OrchestrationV2OlderSettledCursor,
  OrchestrationV2GetOlderSettledThreadsInput,
  OrchestrationV2WorktreeThreadIds,
  OrchestrationV2SubscribeThreadInput,
  OrchestrationV2DispatchCommandError,
  OrchestrationV2GetThreadProjectionError,
  OrchestrationV2GetShellSnapshotError,
  OrchestrationV2ThreadLaunchError,
  OrchestrationV2StopWorkflowInput,
  OrchestrationV2StopWorkflowError,
  OrchestrationV2ForceStopThreadInput,
  OrchestrationV2ForceStopThreadResult,
  OrchestrationV2ForceStopThreadError,
  OrchestrationV2GetWorkflowScriptInput,
  OrchestrationV2GetWorkflowScriptResult,
  OrchestrationV2GetNativeChildWorkInput,
  OrchestrationV2NativeChildStep,
  OrchestrationV2NativeChildWork,
  OrchestrationV2GetNativeChildWorkResult,
  OrchestrationV2GetNativeChildWorkError,
  OrchestrationWorkflowFileError,
  OrchestrationV2GetTurnItemInput,
  OrchestrationGetWorkflowScriptError,
  OrchestrationV2SearchThreadInput,
  OrchestrationV2ThreadFindMatch,
  OrchestrationV2SearchThreadResult,
  OrchestrationV2SearchThreadError,
  ProviderReplayEntry,
  ProviderReplayTranscript,
  ProviderReplayTranscriptHeader,
  ProviderReplayNdjsonRecord,
} from "../orchestrationV2.ts";
export type { OrchestrationV2GoalCommand } from "../orchestrationV2.ts";
export type OrchestrationV2InternalCommand = Exclude<
  Native.OrchestrationV2InternalCommand,
  {
    readonly type:
      | "delegated_task.remote.request"
      | "delegated_task.remote.complete"
      | "delegated_task.remote.stop"
      | "link_request.record"
      | "thread.guest-share.open"
      | "thread.guest-share.redeem"
      | "thread.guest-message.submit";
  }
>;
export type OrchestrationV2ServerCommand = OrchestrationV2Command | OrchestrationV2InternalCommand;

const IdTableMarker = Schema.optionalKey(Schema.Literal(true));

const turnItemArray = <Members extends ReadonlyArray<Schema.Top & { readonly fields: object }>>(
  union: Schema.Union<Members>,
) => ForwardCompatibleUnionArray(union.members, "type");

const projectedTurnItemArray = <Row extends Schema.Top, Item extends Schema.Top>(
  row: Row,
  rowWithUnknownItem: Item,
) =>
  Schema.Array(rowWithUnknownItem).pipe(
    Schema.decodeTo(
      Schema.Array(Schema.toType(row)),
      SchemaTransformation.transform<ReadonlyArray<Row["Type"]>, ReadonlyArray<Item["Type"]>>({
        decode: (rows) =>
          rows.filter(
            (projected) => !isUnknownUnionMember((projected as { readonly item: unknown }).item),
          ) as ReadonlyArray<Row["Type"]>,
        encode: (rows) => rows,
      }),
    ),
  );

export const OrchestrationV2DelegatedFrom = Native.OrchestrationV2DelegatedFrom.mapFields(
  (fields) => ({ ...Struct.omit(fields, ["environmentId"]) }),
);
export type OrchestrationV2DelegatedFrom = typeof OrchestrationV2DelegatedFrom.Type;

export const OrchestrationV2WorkflowOrigin = Native.OrchestrationV2WorkflowOrigin.mapFields(
  (fields) => ({ ...Struct.omit(fields, ["environmentId"]) }),
);
export type OrchestrationV2WorkflowOrigin = typeof OrchestrationV2WorkflowOrigin.Type;

export const OrchestrationV2AppThread = Native.OrchestrationV2AppThread.mapFields((fields) => ({
  ...fields,
  delegatedFrom: Schema.optional(OrchestrationV2DelegatedFrom),
  workflowRun: Schema.optional(OrchestrationV2WorkflowOrigin),
}));
export type OrchestrationV2AppThread = typeof OrchestrationV2AppThread.Type;

export const OrchestrationV2ThreadVisit = Native.OrchestrationV2ThreadVisit.mapFields((fields) => ({
  ...fields,
  lastVisitedAt: OrchestrationV2AppThread.fields.lastVisitedAt,
  opens: OrchestrationV2AppThread.fields.opens,
}));
export type OrchestrationV2ThreadVisit = typeof OrchestrationV2ThreadVisit.Type;

export function applyOrchestrationV2ThreadVisit<Thread extends OrchestrationV2AppThread>(
  thread: Thread,
  visit: OrchestrationV2ThreadVisit,
): Thread {
  return {
    ...thread,
    lastVisitedAt: visit.lastVisitedAt,
    ...(visit.opens === undefined ? {} : { opens: visit.opens }),
  };
}

export const isDelegatedAppThread = (
  thread: Pick<OrchestrationV2AppThread, "lineage" | "delegatedFrom">,
): boolean => thread.lineage.relationshipToParent === "subagent" || thread.delegatedFrom != null;

export function isProviderNativeSubagentThread(
  thread: Pick<OrchestrationV2AppThread, "lineage" | "creationSource">,
): boolean {
  return thread.lineage.relationshipToParent === "subagent" && thread.creationSource === "provider";
}

export const OrchestrationV2Subagent = Native.OrchestrationV2Subagent.mapFields((fields) => ({
  ...Struct.omit(fields, ["remoteChild"]),
}));
export type OrchestrationV2Subagent = typeof OrchestrationV2Subagent.Type;

export const OrchestrationV2ConversationMessage =
  Native.OrchestrationV2ConversationMessage.mapFields((fields) => ({
    ...Struct.omit(fields, ["linkedSender"]),
    context: Schema.optional(OrchestrationMessageContext),
  }));
export type OrchestrationV2ConversationMessage = typeof OrchestrationV2ConversationMessage.Type;

export const OrchestrationV2TurnItem = Schema.Union([
  Native.OrchestrationV2TurnItem.members[0],
  Native.OrchestrationV2TurnItem.members[1].mapFields((fields) => ({
    ...Struct.omit(fields, ["linkedSender"]),
    workflowScript: OrchestrationV2ConversationMessage.fields.workflowScript,
    context: Schema.optional(OrchestrationMessageContext),
  })),
  Native.OrchestrationV2TurnItem.members[2],
  Native.OrchestrationV2TurnItem.members[3],
  Native.OrchestrationV2TurnItem.members[4],
  Native.OrchestrationV2TurnItem.members[5],
  Native.OrchestrationV2TurnItem.members[6],
  Native.OrchestrationV2TurnItem.members[7],
  Native.OrchestrationV2TurnItem.members[8],
  Native.OrchestrationV2TurnItem.members[9],
  Native.OrchestrationV2TurnItem.members[10],
  Native.OrchestrationV2TurnItem.members[11],
  Native.OrchestrationV2TurnItem.members[12],
  Native.OrchestrationV2TurnItem.members[13],
  Native.OrchestrationV2TurnItem.members[14],
  Native.OrchestrationV2TurnItem.members[15],
  Native.OrchestrationV2TurnItem.members[16],
  Native.OrchestrationV2TurnItem.members[17],
  Native.OrchestrationV2TurnItem.members[18],
  Native.OrchestrationV2TurnItem.members[19],
  Native.OrchestrationV2TurnItem.members[20],
  Native.OrchestrationV2TurnItem.members[21],
  Native.OrchestrationV2TurnItem.members[23],
  Native.OrchestrationV2TurnItem.members[24].mapFields((fields) => ({
    ...Struct.omit(fields, ["remoteChild"]),
  })),
  Native.OrchestrationV2TurnItem.members[25],
]);
export type OrchestrationV2TurnItem = typeof OrchestrationV2TurnItem.Type;

const isUnknownTurnItem = hasUnknownUnionTag(OrchestrationV2TurnItem.members, "type");

export const OrchestrationV2ProjectedTurnItem = Native.OrchestrationV2ProjectedTurnItem.mapFields(
  (fields) => ({ ...fields, item: OrchestrationV2TurnItem }),
);
export type OrchestrationV2ProjectedTurnItem = typeof OrchestrationV2ProjectedTurnItem.Type;

export const OrchestrationV2DomainEvent = Schema.Union([
  Native.OrchestrationV2DomainEvent.members[0].mapFields((fields) => ({
    ...fields,
    payload: OrchestrationV2AppThread,
  })),
  Native.OrchestrationV2DomainEvent.members[1].mapFields((fields) => ({
    ...fields,
    payload: OrchestrationV2AppThread,
  })),
  Native.OrchestrationV2DomainEvent.members[2],
  Native.OrchestrationV2DomainEvent.members[3].mapFields((fields) => ({
    ...fields,
    payload: OrchestrationV2ThreadVisit,
  })),
  Native.OrchestrationV2DomainEvent.members[4],
  Native.OrchestrationV2DomainEvent.members[5],
  Native.OrchestrationV2DomainEvent.members[6],
  Native.OrchestrationV2DomainEvent.members[7],
  Native.OrchestrationV2DomainEvent.members[8],
  Native.OrchestrationV2DomainEvent.members[9],
  Native.OrchestrationV2DomainEvent.members[10],
  Native.OrchestrationV2DomainEvent.members[11].mapFields((fields) => ({
    ...fields,
    payload: OrchestrationV2Subagent,
  })),
  Native.OrchestrationV2DomainEvent.members[12],
  Native.OrchestrationV2DomainEvent.members[13],
  Native.OrchestrationV2DomainEvent.members[14],
  Native.OrchestrationV2DomainEvent.members[15],
  Native.OrchestrationV2DomainEvent.members[16],
  Native.OrchestrationV2DomainEvent.members[17].mapFields((fields) => ({
    ...fields,
    payload: OrchestrationV2ConversationMessage,
  })),
  Native.OrchestrationV2DomainEvent.members[18].mapFields((fields) => ({
    ...fields,
    payload: OrchestrationV2TurnItem,
  })),
  Native.OrchestrationV2DomainEvent.members[19],
  Native.OrchestrationV2DomainEvent.members[20],
  Native.OrchestrationV2DomainEvent.members[21],
  Native.OrchestrationV2DomainEvent.members[22],
  Native.OrchestrationV2DomainEvent.members[23],
  Native.OrchestrationV2DomainEvent.members[24],
  Native.OrchestrationV2DomainEvent.members[25],
]);
export type OrchestrationV2DomainEvent = typeof OrchestrationV2DomainEvent.Type;

export const OrchestrationV2ThreadProjection = Native.OrchestrationV2ThreadProjection.mapFields(
  (fields) => ({
    ...fields,
    thread: OrchestrationV2AppThread,
    subagents: Schema.Array(OrchestrationV2Subagent),
    messages: Schema.Array(OrchestrationV2ConversationMessage),
    turnItems: turnItemArray(OrchestrationV2TurnItem),
    visibleTurnItems: projectedTurnItemArray(
      OrchestrationV2ProjectedTurnItem,
      OrchestrationV2ProjectedTurnItem.mapFields((fields) => ({
        ...fields,
        item: ForwardCompatibleUnion(OrchestrationV2TurnItem.members, "type"),
      })),
    ),
  }),
);
export type OrchestrationV2ThreadProjection = typeof OrchestrationV2ThreadProjection.Type;

export const OrchestrationV2ThreadTranscript = Native.OrchestrationV2ThreadTranscript.mapFields(
  (fields) => ({ ...fields, items: Schema.Array(OrchestrationV2ProjectedTurnItem) }),
);
export type OrchestrationV2ThreadTranscript = typeof OrchestrationV2ThreadTranscript.Type;

export const OrchestrationV2LatestVisibleMessageSummary =
  Native.OrchestrationV2LatestVisibleMessageSummary.mapFields((fields) => ({
    ...fields,
    role: OrchestrationV2ConversationMessage.fields.role,
  }));
export type OrchestrationV2LatestVisibleMessageSummary =
  typeof OrchestrationV2LatestVisibleMessageSummary.Type;

export const OrchestrationV2ThreadShell = Native.OrchestrationV2ThreadShell.mapFields((fields) => ({
  ...fields,
  forkedFrom: Schema.NullOr(OrchestrationV2AppThread.fields.forkedFrom),
  delegatedFrom: Schema.optional(OrchestrationV2DelegatedFrom),
  workflowRun: Schema.optional(OrchestrationV2WorkflowOrigin),
  latestVisibleMessage: Schema.NullOr(OrchestrationV2LatestVisibleMessageSummary),
}));
export type OrchestrationV2ThreadShell = typeof OrchestrationV2ThreadShell.Type;

const LIVE_SHELL_STATUSES: ReadonlySet<Native.OrchestrationV2ShellThreadStatus> = new Set([
  "queued",
  "preparing",
  "starting",
  "running",
  "waiting",
]);

export function isLiveSubagentShell(
  thread: Pick<
    OrchestrationV2ThreadShell,
    "activityRunStatus" | "status" | "pendingRuntimeRequest" | "pendingBackgroundTasks"
  >,
): boolean {
  return (
    (thread.activityRunStatus ?? null) !== null ||
    LIVE_SHELL_STATUSES.has(thread.status) ||
    thread.pendingRuntimeRequest !== null ||
    (thread.pendingBackgroundTasks?.length ?? 0) > 0
  );
}

export function isOlderSettledThreadShell(
  thread: Pick<OrchestrationV2ThreadShell, "lineage" | "settledOverride" | "settledAt">,
  beforeMs: number,
): boolean {
  return (
    Native.isListedThreadLineage(thread.lineage) &&
    thread.settledOverride === "settled" &&
    thread.settledAt !== null &&
    DateTime.toEpochMillis(thread.settledAt) < beforeMs
  );
}

export const OrchestrationV2ThreadShellSnapshot =
  Native.OrchestrationV2ThreadShellSnapshot.mapFields((fields) => ({
    ...fields,
    threads: Schema.Array(OrchestrationV2ThreadShell),
    archivedThreads: Schema.Array(OrchestrationV2ThreadShell),
  }));
export type OrchestrationV2ThreadShellSnapshot = typeof OrchestrationV2ThreadShellSnapshot.Type;

export const OrchestrationV2ShellSnapshot = Native.OrchestrationV2ShellSnapshot.mapFields(
  (fields) => ({
    ...fields,
    threads: OrchestrationV2ThreadShellSnapshot.fields.threads,
    archivedThreads: OrchestrationV2ThreadShellSnapshot.fields.archivedThreads,
  }),
);
export type OrchestrationV2ShellSnapshot = typeof OrchestrationV2ShellSnapshot.Type;

export const OrchestrationV2ShellHttpSnapshot = Native.OrchestrationV2ShellHttpSnapshot.mapFields(
  (fields) => ({
    ...fields,
    threads: OrchestrationV2ShellSnapshot.fields.threads,
    archivedThreads: OrchestrationV2ShellSnapshot.fields.archivedThreads,
  }),
);
export type OrchestrationV2ShellHttpSnapshot = typeof OrchestrationV2ShellHttpSnapshot.Type;

export const OrchestrationV2ShellStreamItem = Schema.Union([
  Native.OrchestrationV2ShellStreamItem.members[0],
  Native.OrchestrationV2ShellStreamItem.members[1],
  Native.OrchestrationV2ShellStreamItem.members[2].mapFields((fields) => ({
    ...fields,
    snapshot: OrchestrationV2ShellSnapshot,
  })),
  Native.OrchestrationV2ShellStreamItem.members[3],
  Native.OrchestrationV2ShellStreamItem.members[4],
  Native.OrchestrationV2ShellStreamItem.members[5].mapFields((fields) => ({
    ...fields,
    thread: OrchestrationV2ThreadShell,
  })),
  Native.OrchestrationV2ShellStreamItem.members[6],
]);
export type OrchestrationV2ShellStreamItem = typeof OrchestrationV2ShellStreamItem.Type;

export const OrchestrationV2StoredEvent = Native.OrchestrationV2StoredEvent.mapFields((fields) => ({
  ...fields,
  event: OrchestrationV2DomainEvent,
}));
export type OrchestrationV2StoredEvent = typeof OrchestrationV2StoredEvent.Type;

export const OrchestrationV2AppThreadJson = Native.OrchestrationV2AppThreadJson.mapFields(
  (fields) => ({
    ...fields,
    delegatedFrom: OrchestrationV2AppThread.fields.delegatedFrom,
    workflowRun: OrchestrationV2AppThread.fields.workflowRun,
  }),
);
export type OrchestrationV2AppThreadJson = typeof OrchestrationV2AppThreadJson.Type;

export const OrchestrationV2ThreadVisitJson = Native.OrchestrationV2ThreadVisitJson.mapFields(
  (fields) => ({
    ...fields,
    lastVisitedAt: OrchestrationV2AppThreadJson.fields.lastVisitedAt,
    opens: OrchestrationV2AppThreadJson.fields.opens,
  }),
);
export type OrchestrationV2ThreadVisitJson = typeof OrchestrationV2ThreadVisitJson.Type;

export const OrchestrationV2SubagentJson = Native.OrchestrationV2SubagentJson.mapFields(
  (fields) => ({ ...Struct.omit(fields, ["remoteChild"]) }),
);
export type OrchestrationV2SubagentJson = typeof OrchestrationV2SubagentJson.Type;

export const OrchestrationV2ConversationMessageJson =
  Native.OrchestrationV2ConversationMessageJson.mapFields((fields) => ({
    ...Struct.omit(fields, ["linkedSender"]),
    context: OrchestrationV2ConversationMessage.fields.context,
  }));
export type OrchestrationV2ConversationMessageJson =
  typeof OrchestrationV2ConversationMessageJson.Type;

export const OrchestrationV2TurnItemJson = Schema.Union([
  Native.OrchestrationV2TurnItemJson.members[0],
  Native.OrchestrationV2TurnItemJson.members[1].mapFields((fields) => ({
    ...Struct.omit(fields, ["linkedSender"]),
    workflowScript: OrchestrationV2ConversationMessage.fields.workflowScript,
    context: Schema.optional(OrchestrationMessageContext),
  })),
  Native.OrchestrationV2TurnItemJson.members[2],
  Native.OrchestrationV2TurnItemJson.members[3],
  Native.OrchestrationV2TurnItemJson.members[4],
  Native.OrchestrationV2TurnItemJson.members[5],
  Native.OrchestrationV2TurnItemJson.members[6],
  Native.OrchestrationV2TurnItemJson.members[7],
  Native.OrchestrationV2TurnItemJson.members[8],
  Native.OrchestrationV2TurnItemJson.members[9],
  Native.OrchestrationV2TurnItemJson.members[10],
  Native.OrchestrationV2TurnItemJson.members[11],
  Native.OrchestrationV2TurnItemJson.members[12],
  Native.OrchestrationV2TurnItemJson.members[13],
  Native.OrchestrationV2TurnItemJson.members[14],
  Native.OrchestrationV2TurnItemJson.members[15],
  Native.OrchestrationV2TurnItemJson.members[16],
  Native.OrchestrationV2TurnItemJson.members[17],
  Native.OrchestrationV2TurnItemJson.members[18],
  Native.OrchestrationV2TurnItemJson.members[19],
  Native.OrchestrationV2TurnItemJson.members[20],
  Native.OrchestrationV2TurnItemJson.members[21],
  Native.OrchestrationV2TurnItemJson.members[23],
  Native.OrchestrationV2TurnItemJson.members[24].mapFields((fields) => ({
    ...Struct.omit(fields, ["remoteChild"]),
  })),
  Native.OrchestrationV2TurnItemJson.members[25],
]);
export type OrchestrationV2TurnItemJson = typeof OrchestrationV2TurnItemJson.Type;

export const OrchestrationV2ProjectedTurnItemJson =
  Native.OrchestrationV2ProjectedTurnItemJson.mapFields((fields) => ({
    ...fields,
    item: OrchestrationV2TurnItemJson,
  }));
export type OrchestrationV2ProjectedTurnItemJson = typeof OrchestrationV2ProjectedTurnItemJson.Type;

export const OrchestrationV2ThreadProjectionJson =
  Native.OrchestrationV2ThreadProjectionJson.mapFields((fields) => ({
    ...fields,
    thread: OrchestrationV2AppThreadJson,
    subagents: Schema.Array(OrchestrationV2SubagentJson),
    messages: Schema.Array(OrchestrationV2ConversationMessageJson),
    turnItems: turnItemArray(OrchestrationV2TurnItemJson),
    visibleTurnItems: projectedTurnItemArray(
      OrchestrationV2ProjectedTurnItemJson,
      OrchestrationV2ProjectedTurnItemJson.mapFields((fields) => ({
        ...fields,
        item: ForwardCompatibleUnion(OrchestrationV2TurnItemJson.members, "type"),
      })),
    ),
  }));
export type OrchestrationV2ThreadProjectionJson = typeof OrchestrationV2ThreadProjectionJson.Type;

export const OrchestrationV2LatestVisibleMessageSummaryJson =
  Native.OrchestrationV2LatestVisibleMessageSummaryJson.mapFields((fields) => ({
    ...fields,
    role: OrchestrationV2LatestVisibleMessageSummary.fields.role,
  }));
export type OrchestrationV2LatestVisibleMessageSummaryJson =
  typeof OrchestrationV2LatestVisibleMessageSummaryJson.Type;

export const OrchestrationV2ThreadShellJson = Native.OrchestrationV2ThreadShellJson.mapFields(
  (fields) => ({
    ...fields,
    forkedFrom: OrchestrationV2ThreadShell.fields.forkedFrom,
    delegatedFrom: OrchestrationV2ThreadShell.fields.delegatedFrom,
    workflowRun: OrchestrationV2ThreadShell.fields.workflowRun,
    latestVisibleMessage: Schema.NullOr(OrchestrationV2LatestVisibleMessageSummaryJson),
  }),
);
export type OrchestrationV2ThreadShellJson = typeof OrchestrationV2ThreadShellJson.Type;

export const OrchestrationV2ShellSnapshotJson = Native.OrchestrationV2ShellSnapshotJson.mapFields(
  (fields) => ({
    ...fields,
    threads: Schema.Array(OrchestrationV2ThreadShellJson),
    archivedThreads: Schema.Array(OrchestrationV2ThreadShellJson),
  }),
);
export type OrchestrationV2ShellSnapshotJson = typeof OrchestrationV2ShellSnapshotJson.Type;

export const OrchestrationV2DomainEventJson = Schema.Union([
  Native.OrchestrationV2DomainEventJson.members[0].mapFields((fields) => ({
    ...fields,
    payload: OrchestrationV2AppThreadJson,
  })),
  Native.OrchestrationV2DomainEventJson.members[1].mapFields((fields) => ({
    ...fields,
    payload: OrchestrationV2AppThreadJson,
  })),
  Native.OrchestrationV2DomainEventJson.members[2],
  Native.OrchestrationV2DomainEventJson.members[3].mapFields((fields) => ({
    ...fields,
    payload: OrchestrationV2ThreadVisitJson,
  })),
  Native.OrchestrationV2DomainEventJson.members[4],
  Native.OrchestrationV2DomainEventJson.members[5],
  Native.OrchestrationV2DomainEventJson.members[6],
  Native.OrchestrationV2DomainEventJson.members[7],
  Native.OrchestrationV2DomainEventJson.members[8],
  Native.OrchestrationV2DomainEventJson.members[9],
  Native.OrchestrationV2DomainEventJson.members[10],
  Native.OrchestrationV2DomainEventJson.members[11].mapFields((fields) => ({
    ...fields,
    payload: OrchestrationV2SubagentJson,
  })),
  Native.OrchestrationV2DomainEventJson.members[12],
  Native.OrchestrationV2DomainEventJson.members[13],
  Native.OrchestrationV2DomainEventJson.members[14],
  Native.OrchestrationV2DomainEventJson.members[15],
  Native.OrchestrationV2DomainEventJson.members[16],
  Native.OrchestrationV2DomainEventJson.members[17].mapFields((fields) => ({
    ...fields,
    payload: OrchestrationV2ConversationMessageJson,
  })),
  Native.OrchestrationV2DomainEventJson.members[18].mapFields((fields) => ({
    ...fields,
    payload: OrchestrationV2TurnItemJson,
  })),
  Native.OrchestrationV2DomainEventJson.members[19],
  Native.OrchestrationV2DomainEventJson.members[20],
  Native.OrchestrationV2DomainEventJson.members[21],
  Native.OrchestrationV2DomainEventJson.members[22],
  Native.OrchestrationV2DomainEventJson.members[23],
  Native.OrchestrationV2DomainEventJson.members[24],
  Native.OrchestrationV2DomainEventJson.members[25],
]);
export type OrchestrationV2DomainEventJson = typeof OrchestrationV2DomainEventJson.Type;

export const OrchestrationV2Command = Schema.Union([
  Native.OrchestrationV2Command.members[0],
  Native.OrchestrationV2Command.members[1]
    .mapFields((fields) => ({
      ...fields,
      delegatedFrom: Schema.optional(OrchestrationV2DelegatedFrom),
      workflowRun: Schema.optional(OrchestrationV2WorkflowOrigin),
      initialMessage: Schema.optional(
        Schema.Struct({
          messageId: MessageId,
          text: Schema.String,
          attachments: Schema.Array(ChatAttachment),
          context: Schema.optional(OrchestrationMessageContext),
          titleSeed: Schema.optional(TrimmedNonEmptyString),
          scheduledTaskId: Schema.optional(ScheduledTaskId),
          senderThreadId: Schema.optional(ThreadId),
          outputSchema: Schema.optional(Schema.Record(Schema.String, Schema.Json)),
          workspaceStrategy: Schema.optional(Native.OrchestrationV2ThreadLaunchWorkspaceStrategy),
        }),
      ),
    }))
    .pipe(strictStruct),
  Native.OrchestrationV2Command.members[2],
  Native.OrchestrationV2Command.members[5],
  Native.OrchestrationV2Command.members[6],
  Native.OrchestrationV2Command.members[7],
  Native.OrchestrationV2Command.members[8],
  Native.OrchestrationV2Command.members[9],
  Native.OrchestrationV2Command.members[10],
  Native.OrchestrationV2Command.members[11],
  Native.OrchestrationV2Command.members[12],
  Native.OrchestrationV2Command.members[13],
  Native.OrchestrationV2Command.members[14],
  Native.OrchestrationV2Command.members[15],
  Native.OrchestrationV2Command.members[16],
  Native.OrchestrationV2Command.members[17],
  Native.OrchestrationV2Command.members[18],
  Native.OrchestrationV2Command.members[19],
  Native.OrchestrationV2Command.members[20],
  Native.OrchestrationV2Command.members[21],
  Native.OrchestrationV2Command.members[22],
  Native.OrchestrationV2Command.members[23],
  Native.OrchestrationV2Command.members[24],
  Native.OrchestrationV2Command.members[25],
  Native.OrchestrationV2Command.members[26],
  Native.OrchestrationV2Command.members[27],
  Native.OrchestrationV2Command.members[28],
  Native.OrchestrationV2Command.members[29],
  Native.OrchestrationV2Command.members[30],
  Native.OrchestrationV2Command.members[31],
  Native.OrchestrationV2Command.members[32],
  Native.OrchestrationV2Command.members[33]
    .mapFields((fields) => ({
      ...Struct.omit(fields, ["linkedSender", "guestMessageId"]),
      context: Schema.optional(OrchestrationMessageContext),
    }))
    .pipe(strictStruct),
  Native.OrchestrationV2Command.members[34],
  Native.OrchestrationV2Command.members[35],
  Native.OrchestrationV2Command.members[36],
  Native.OrchestrationV2Command.members[37],
  Native.OrchestrationV2Command.members[38],
  Native.OrchestrationV2Command.members[39],
  Native.OrchestrationV2Command.members[40],
  Native.OrchestrationV2Command.members[41],
  Native.OrchestrationV2Command.members[42],
  Native.OrchestrationV2Command.members[43],
  Native.OrchestrationV2Command.members[44],
  Native.OrchestrationV2Command.members[45],
  Native.OrchestrationV2Command.members[46]
    .mapFields((fields) => ({ ...fields, context: Schema.optional(OrchestrationMessageContext) }))
    .pipe(strictStruct),
  Native.OrchestrationV2Command.members[47],
  Native.OrchestrationV2Command.members[48],
  Native.OrchestrationV2Command.members[49],
  Native.OrchestrationV2Command.members[50],
  Native.OrchestrationV2Command.members[51],
  Native.OrchestrationV2Command.members[52],
  Native.OrchestrationV2Command.members[53],
  Native.OrchestrationV2Command.members[54],
  Native.OrchestrationV2Command.members[55],
  Native.OrchestrationV2Command.members[56],
  Native.OrchestrationV2Command.members[57],
]);
export type OrchestrationV2Command = typeof OrchestrationV2Command.Type;

export const OrchestrationV2ArchivedShellSnapshot =
  Native.OrchestrationV2ArchivedShellSnapshot.mapFields((fields) => ({
    ...fields,
    threads: Schema.Array(OrchestrationV2ThreadShell),
  }));
export type OrchestrationV2ArchivedShellSnapshot = typeof OrchestrationV2ArchivedShellSnapshot.Type;

export const OrchestrationV2ThreadLaunchInput = Native.OrchestrationV2ThreadLaunchInput.mapFields(
  (fields) => ({
    ...fields,
    initialMessage: Schema.optional(
      Schema.Struct({
        messageId: Schema.optional(MessageId),
        text: Schema.String,
        context: Schema.optional(OrchestrationMessageContext),
        attachments: Schema.Array(ChatAttachment),
      }),
    ),
  }),
).pipe(strictStruct);
export type OrchestrationV2ThreadLaunchInput = typeof OrchestrationV2ThreadLaunchInput.Type;

export const OrchestrationV2ThreadLaunchResult = Native.OrchestrationV2ThreadLaunchResult.mapFields(
  (fields) => ({ ...fields, projection: OrchestrationV2ThreadProjection }),
);
export type OrchestrationV2ThreadLaunchResult = typeof OrchestrationV2ThreadLaunchResult.Type;

export const OrchestrationV2ThreadFamily = Native.OrchestrationV2ThreadFamily.mapFields(
  (fields) => ({ ...fields, threads: Schema.Array(OrchestrationV2ThreadShell) }),
);
export type OrchestrationV2ThreadFamily = typeof OrchestrationV2ThreadFamily.Type;

export const OrchestrationV2SearchThreadsResult =
  Native.OrchestrationV2SearchThreadsResult.mapFields((fields) => ({
    ...fields,
    threads: Schema.optionalKey(Schema.Array(OrchestrationV2ThreadShell)),
  }));
export type OrchestrationV2SearchThreadsResult = typeof OrchestrationV2SearchThreadsResult.Type;

export const OrchestrationV2OlderSettledThreadsPage =
  Native.OrchestrationV2OlderSettledThreadsPage.mapFields((fields) => ({
    ...fields,
    threads: Schema.Array(OrchestrationV2ThreadShell),
  }));
export type OrchestrationV2OlderSettledThreadsPage =
  typeof OrchestrationV2OlderSettledThreadsPage.Type;

export const OrchestrationV2ThreadDetailSnapshot =
  Native.OrchestrationV2ThreadDetailSnapshot.mapFields((fields) => ({
    ...fields,
    projection: OrchestrationV2ThreadProjection,
  }));
export type OrchestrationV2ThreadDetailSnapshot = typeof OrchestrationV2ThreadDetailSnapshot.Type;

export const OrchestrationV2ThreadBoundedSnapshot = withRecordIdTable(
  Schema.Struct({
    snapshotSequence: NonNegativeInt,
    projection: OrchestrationV2ThreadProjection,
    historyCursor: Schema.NullOr(TrimmedNonEmptyString),
    hasMoreHistory: Schema.Boolean,
    latestLocalTurnOrdinal: Schema.NullOr(NonNegativeInt),
    /**
     * Set only for clients that opted in: `projection.turnItems` omits the items
     * of local visible rows, which lead the full list. Clients must restore them
     * with `boundedSnapshotProjection` before using the projection.
     */
    turnItemsOmitLocalVisible: Schema.optionalKey(Schema.Literal(true)),
    idTable: IdTableMarker,
  }),
  () => "projection",
);
export type OrchestrationV2ThreadBoundedSnapshot = typeof OrchestrationV2ThreadBoundedSnapshot.Type;

export const OrchestrationV2ThreadHistoryPage = withRecordIdTable(
  Schema.Struct({
    snapshotSequence: NonNegativeInt,
    items: projectedTurnItemArray(
      OrchestrationV2ProjectedTurnItem,
      OrchestrationV2ProjectedTurnItem.mapFields((fields) => ({
        ...fields,
        item: ForwardCompatibleUnion(OrchestrationV2TurnItem.members, "type"),
      })),
    ),
    nextCursor: Schema.NullOr(TrimmedNonEmptyString),
    hasMoreHistory: Schema.Boolean,
    /** Records of the page's subagent items, which a bounded snapshot can omit. */
    subagents: Schema.optionalKey(Schema.Array(OrchestrationV2Subagent)),
    idTable: IdTableMarker,
  }),
  () => null,
);
export type OrchestrationV2ThreadHistoryPage = typeof OrchestrationV2ThreadHistoryPage.Type;

const knownDomainEventTypes: ReadonlySet<string> = new Set(
  OrchestrationV2DomainEvent.members.flatMap((member) => {
    const type = member.fields.type;
    return "literals" in type ? type.literals : [type.literal];
  }),
);

export function isKnownOrchestrationV2EventType(type: string): boolean {
  return knownDomainEventTypes.has(type);
}

const OrchestrationV2UnknownThreadStreamEvent = Schema.Struct({
  kind: Schema.Literal("event"),
  sequence: NonNegativeInt,
  event: Schema.Struct({
    type: Schema.String,
    payload: Schema.optional(Schema.Unknown),
  }).check(
    Schema.makeFilter(
      (event) =>
        !knownDomainEventTypes.has(event.type) ||
        (event.type === "turn-item.updated" && isUnknownTurnItem(event.payload)) ||
        "A known event type must decode in full.",
    ),
  ),
}).pipe(
  Schema.decodeTo(
    Schema.Struct({
      kind: Schema.Literal("unknown-event"),
      sequence: NonNegativeInt,
      eventType: Schema.String,
    }),
    {
      decode: SchemaGetter.transform((item) => ({
        kind: "unknown-event" as const,
        sequence: item.sequence,
        eventType: item.event.type,
      })),
      encode: SchemaGetter.forbidden(() => "Servers never send unknown thread events."),
    },
  ),
);

export const OrchestrationV2ThreadStreamItem = withRecordIdTable(
  Schema.Union([
    Schema.Struct({
      kind: Schema.Literal("synchronized"),
    }),
    Schema.Struct({
      kind: Schema.Literal("snapshot"),
      snapshotSequence: NonNegativeInt,
      projection: OrchestrationV2ThreadProjection,
      historyCursor: Schema.optionalKey(Schema.NullOr(TrimmedNonEmptyString)),
      hasMoreHistory: Schema.optionalKey(Schema.Boolean),
      latestLocalTurnOrdinal: Schema.optionalKey(Schema.NullOr(NonNegativeInt)),
      turnItemsOmitLocalVisible: Schema.optionalKey(Schema.Literal(true)),
      idTable: IdTableMarker,
    }),
    Schema.Struct({
      kind: Schema.Literal("event"),
      sequence: NonNegativeInt,
      event: OrchestrationV2DomainEvent,
    }),
    OrchestrationV2UnknownThreadStreamEvent,
  ]),
  (item) => (item.kind === "snapshot" ? "projection" : undefined),
);
export type OrchestrationV2ThreadStreamItem = typeof OrchestrationV2ThreadStreamItem.Type;

export const OrchestrationV2GetTurnItemResult = Native.OrchestrationV2GetTurnItemResult.mapFields(
  (fields) => ({ ...fields, item: Schema.NullOr(OrchestrationV2TurnItem) }),
);
export type OrchestrationV2GetTurnItemResult = typeof OrchestrationV2GetTurnItemResult.Type;

export const OrchestrationV2RpcSchemas = {
  searchThread: {
    input: Native.OrchestrationV2SearchThreadInput,
    output: Native.OrchestrationV2SearchThreadResult,
  },
  dispatchCommand: {
    input: OrchestrationV2Command,
    output: Native.OrchestrationV2DispatchCommandResult,
  },
  getTurnDiff: {
    input: OrchestrationGetTurnDiffInput,
    output: OrchestrationGetTurnDiffResult,
  },
  getFullThreadDiff: {
    input: OrchestrationGetFullThreadDiffInput,
    output: OrchestrationGetFullThreadDiffResult,
  },
  getArchivedShellSnapshot: {
    input: Schema.Struct({}),
    output: OrchestrationV2ArchivedShellSnapshot,
  },
  getThreadFamily: {
    input: Native.OrchestrationV2GetThreadFamilyInput,
    output: OrchestrationV2ThreadFamily,
  },
  getThreadTitles: {
    input: Native.OrchestrationV2GetThreadTitlesInput,
    output: Native.OrchestrationV2ThreadTitles,
  },
  getThreadLinkMetadata: {
    input: Native.OrchestrationV2GetThreadTitlesInput,
    output: Schema.Record(ThreadId, Native.OrchestrationV2ThreadLinkMetadata),
  },
  getWorktreeThreadIds: {
    input: Native.OrchestrationV2GetWorktreeThreadIdsInput,
    output: Native.OrchestrationV2WorktreeThreadIds,
  },
  getOlderSettledThreads: {
    input: Native.OrchestrationV2GetOlderSettledThreadsInput,
    output: OrchestrationV2OlderSettledThreadsPage,
  },
  getThreadProjection: {
    input: Native.OrchestrationV2GetThreadProjectionInput,
    output: OrchestrationV2ThreadProjection,
  },
  stopWorkflow: {
    input: Native.OrchestrationV2StopWorkflowInput,
    output: Schema.Void,
  },
  forceStopThread: {
    input: Native.OrchestrationV2ForceStopThreadInput,
    output: Native.OrchestrationV2ForceStopThreadResult,
  },
  getWorkflowScript: {
    input: Native.OrchestrationV2GetWorkflowScriptInput,
    output: Native.OrchestrationV2GetWorkflowScriptResult,
  },
  getNativeChildWork: {
    input: Native.OrchestrationV2GetNativeChildWorkInput,
    output: Native.OrchestrationV2GetNativeChildWorkResult,
  },
  getTurnItem: {
    input: Native.OrchestrationV2GetTurnItemInput,
    output: OrchestrationV2GetTurnItemResult,
  },
  launchThread: {
    input: OrchestrationV2ThreadLaunchInput,
    output: OrchestrationV2ThreadLaunchResult,
  },
  subscribeShell: {
    input: Native.OrchestrationV2SubscribeShellInput,
    output: OrchestrationV2ShellStreamItem,
  },
  subscribeThread: {
    input: Native.OrchestrationV2SubscribeThreadInput,
    output: OrchestrationV2ThreadStreamItem,
  },
  subscribeCommandOutput: {
    input: Native.OrchestrationV2SubscribeCommandOutputInput,
    output: Native.OrchestrationV2CommandOutputFrame,
  },
  subscribePromptSuggestion: {
    input: Native.OrchestrationV2SubscribePromptSuggestionInput,
    output: Native.OrchestrationV2PromptSuggestion,
  },
} as const;
const LEADING_COMMAND = /^\s*(?:\/|\p{Sc}[a-zA-Z0-9:_-]*[a-zA-Z])/u;

export function withMessageSenderNote(
  message: {
    readonly createdBy: Native.OrchestrationV2Actor;
    readonly creationSource: Native.OrchestrationV2CreationSource;
    readonly scheduledTaskId?: ScheduledTaskId | undefined;
    readonly senderThreadId?: ThreadId | undefined;
  },
  text: string,
): string {
  const agent = message.createdBy === "agent";
  const note =
    agent && message.senderThreadId !== undefined
      ? `[T3 Code: the agent in T3 thread ${JSON.stringify(message.senderThreadId)} sent this message, not the user.]`
      : message.scheduledTaskId !== undefined
        ? `[T3 Code: scheduled task ${JSON.stringify(message.scheduledTaskId)} sent this prompt, not the user typing in this chat.]`
        : agent && message.creationSource === "mcp"
          ? "[T3 Code: this message came through T3 Code's tools, not from the user typing in this chat.]"
          : undefined;
  if (note === undefined || LEADING_COMMAND.test(text)) return text;
  return text === "" ? note : `${note}\n\n${text}`;
}
