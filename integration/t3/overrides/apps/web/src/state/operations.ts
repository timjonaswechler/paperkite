import {
  CheckpointId,
  CheckpointScopeId,
  CommandId,
  MessageId,
  ORCHESTRATION_V2_WS_METHODS,
  OrchestrationV2CheckpointUnavailableError,
  ThreadId,
  WS_METHODS,
  type ChatAttachment,
  type ModelSelection,
  type NodeId,
  type OrchestrationV2Command,
  type OrchestrationV2CreationSource,
  type PlanId,
  type ProjectIconOverride,
  type ProjectId,
  type ProjectScript,
  type ProjectTrackedFolder,
  type ProviderApprovalDecision,
  type ProviderInteractionMode,
  type ProviderUserInputAnswers,
  type RunId,
  type RuntimeMode,
  type RuntimeRequestId,
  type ThreadEnvMode,
  type UploadChatAttachment,
} from "@t3tools/contracts/single-server";
import { derivePendingBackgroundWork } from "@t3tools/shared/orchestrationV2PendingBackgroundWork";
import { remapComposerContextAttachments } from "@t3tools/shared/single-server/composerContextReferences";
import * as Cause from "effect/Cause";
import * as SecureRandom from "effect/crypto/SecureRandom";
import * as Effect from "effect/Effect";
import * as Exit from "effect/Exit";
import * as Option from "effect/Option";
import * as RpcClientError from "effect/rpc/RpcClientError";
import * as Schema from "effect/Schema";
import * as Stream from "effect/Stream";
import * as SubscriptionRef from "effect/SubscriptionRef";
import { msg } from "gt-react";
import { m } from "~/i18n/messages";

import { ServerConnection } from "@t3tools/client-runtime/single-server/connection";
import {
  RpcUnavailableError,
  getInitialServerConfig,
  request,
} from "@t3tools/client-runtime/single-server/rpc";

interface CommandMetadata {
  readonly commandId?: CommandId;
  readonly createdAt?: string;
  readonly creationSource?: OrchestrationV2CreationSource;
}

export interface CreateProjectInput extends CommandMetadata {
  readonly projectId: ProjectId;
  readonly title: string;
  readonly workspaceRoot: string;
  readonly createWorkspaceRootIfMissing?: boolean;
  readonly defaultModelSelection?: ModelSelection | null;
  readonly scripts?: ReadonlyArray<ProjectScript>;
  readonly trackedFolders?: ReadonlyArray<ProjectTrackedFolder>;
}

export interface UpdateProjectInput extends CommandMetadata {
  readonly projectId: ProjectId;
  readonly title?: string;
  readonly workspaceRoot?: string;
  readonly defaultModelSelection?: ModelSelection | null;
  readonly autoPull?: boolean;
  readonly projectIcon?: ProjectIconOverride | null;
  readonly faviconPath?: string | null;
  readonly defaultThreadEnvMode?: ThreadEnvMode | null;
  readonly scripts?: ReadonlyArray<ProjectScript>;
  /** Replaces the whole list. Paths only mean something on the project's own environment. */
  readonly trackedFolders?: ReadonlyArray<ProjectTrackedFolder>;
  /** Added to, and removed by path from, the list as the server has it. */
  readonly trackFolders?: ReadonlyArray<ProjectTrackedFolder>;
  readonly untrackFolders?: ReadonlyArray<string>;
  readonly pinned?: boolean;
  readonly archived?: boolean;
}

export interface DeleteProjectInput extends CommandMetadata {
  readonly projectId: ProjectId;
  readonly force?: boolean;
}

export interface CreateThreadInput extends CommandMetadata {
  readonly threadId: ThreadId;
  readonly projectId: ProjectId;
  readonly title: string;
  readonly modelSelection: ModelSelection;
  readonly runtimeMode: RuntimeMode;
  readonly interactionMode: ProviderInteractionMode;
  readonly branch: string | null;
  readonly worktreePath: string | null;
}

export interface ThreadCommandInput extends CommandMetadata {
  readonly threadId: ThreadId;
}

export interface DeleteThreadInput extends ThreadCommandInput {
  /** The server deletes only a thread with no runs and no messages. */
  readonly onlyIfUnused?: boolean;
}
export type ArchiveThreadInput = ThreadCommandInput;
export type UnarchiveThreadInput = ThreadCommandInput;
export type SettleThreadInput = ThreadCommandInput;

export interface UnsettleThreadInput extends ThreadCommandInput {
  readonly reason: "user";
  readonly restoreUnsettledAt?: string | null;
}

export interface PinThreadInput extends ThreadCommandInput {
  readonly orderKey?: string;
}
export type UnpinThreadInput = ThreadCommandInput;

export interface ReorderPinnedThreadInput extends ThreadCommandInput {
  readonly orderKey: string;
}

export interface ReorderActiveThreadInput extends ThreadCommandInput {
  readonly orderKey: string;
}

export interface SnoozeThreadInput extends ThreadCommandInput {
  readonly snoozedUntil: string;
}

export interface UnsnoozeThreadInput extends ThreadCommandInput {
  readonly reason: "user";
}

export interface VisitThreadInput extends ThreadCommandInput {
  readonly visitedAt: string;
  /** Counts toward search frecency; `searchQuery` is the palette query that picked it. */
  readonly opened?: boolean;
  readonly searchQuery?: string;
}

export type MarkThreadUnreadInput = ThreadCommandInput;

export interface UpdateThreadMetadataInput extends ThreadCommandInput {
  readonly limitRecovery?:
    | import("@t3tools/contracts/single-server").OrchestrationV2LimitRecoveryUpdate
    | null;
  readonly title?: string;
  readonly modelSelection?: ModelSelection;
  readonly branch?: string | null;
  readonly worktreePath?: string | null;
  readonly regenerateTitle?: boolean;
  readonly expectedEmpty?: boolean;
}

export interface SetThreadRuntimeModeInput extends ThreadCommandInput {
  readonly runtimeMode: RuntimeMode;
}

export interface SetThreadInteractionModeInput extends ThreadCommandInput {
  readonly interactionMode: ProviderInteractionMode;
}

interface StartThreadBootstrap {
  readonly createThread?: {
    readonly projectId: ProjectId;
    readonly title: string;
    readonly modelSelection: ModelSelection;
    readonly runtimeMode: RuntimeMode;
    readonly interactionMode: ProviderInteractionMode;
    readonly branch: string | null;
    readonly worktreePath: string | null;
    readonly createdAt: string;
  };
  readonly runSetupScript?: boolean;
}

export interface StartThreadTurnInput extends ThreadCommandInput {
  readonly manualContinuationOfRunId?: RunId;
  readonly message: {
    readonly messageId: MessageId;
    readonly role: "user";
    readonly text: string;
    readonly attachments: ReadonlyArray<ChatAttachment | UploadChatAttachment>;
    readonly context?: import("@t3tools/contracts/single-server").OrchestrationMessageContext;
    readonly idleCompaction?: import("@t3tools/contracts/single-server").OrchestrationV2IdleCompaction;
  };
  readonly modelSelection?: ModelSelection;
  readonly titleSeed?: string;
  readonly runtimeMode: RuntimeMode;
  readonly interactionMode: ProviderInteractionMode;
  readonly bootstrap?: StartThreadBootstrap;
  readonly sourceProposedPlan?: { readonly threadId: ThreadId; readonly planId: PlanId };
  readonly dispatchMode?: "auto" | "queue" | "steer" | "restart" | "start";
  /** Start a new provider session; needs the server's `freshContext` capability. */
  readonly freshContext?: boolean;
  /** Defaults to true. Callers with their own retry queue opt out so a dead socket fails fast. */
  readonly resendAfterSocketLoss?: boolean;
}

export interface InterruptThreadTurnInput extends ThreadCommandInput {
  readonly runId?: RunId;
  readonly subagentId?: NodeId;
  readonly turnId?: string;
}

export interface RespondToThreadApprovalInput extends ThreadCommandInput {
  readonly requestId: RuntimeRequestId;
  readonly decision: ProviderApprovalDecision;
  readonly feedback?: string;
}

export interface RespondToThreadUserInputInput extends ThreadCommandInput {
  readonly requestId: RuntimeRequestId;
  readonly answers: ProviderUserInputAnswers;
  readonly attachmentsByQuestionId?: import("@t3tools/contracts").UserInputAttachments;
}

export interface DismissThreadUserInputInput extends ThreadCommandInput {
  readonly requestId: RuntimeRequestId;
}

export interface RevertThreadCheckpointInput extends ThreadCommandInput {
  readonly restoreFiles?: boolean;
  readonly checkpointId?: string;
  readonly scopeId?: string;
  readonly turnCount?: number;
}

export type StopThreadSessionInput = ThreadCommandInput;

export interface ForkThreadFromRunInput extends CommandMetadata {
  readonly sourceThreadId: ThreadId;
  readonly targetThreadId: ThreadId;
  readonly runId: RunId;
  readonly title?: string;
}

export interface ForkSideChatInput extends CommandMetadata {
  readonly sourceThreadId: ThreadId;
  readonly targetThreadId: ThreadId;
  readonly title?: string;
}

export interface MergeThreadBackInput extends CommandMetadata {
  readonly sourceThreadId: ThreadId;
  readonly targetThreadId: ThreadId;
  readonly runId: RunId;
}

export interface ResumeThreadQueueInput extends ThreadCommandInput {
  readonly runId?: RunId;
}

export interface PromoteQueuedRunInput extends ThreadCommandInput {
  readonly queuedRunId: RunId;
  readonly targetRunId: RunId;
}

export interface CancelQueuedRunInput extends ThreadCommandInput {
  readonly runId: RunId;
}

export interface RetryWorkspacePreparationInput extends ThreadCommandInput {
  readonly runId: RunId;
}

export interface EditQueuedRunInput extends ThreadCommandInput {
  readonly modelSelection?: ModelSelection;
  readonly runId: RunId;
  readonly text: string;
  /**
   * Full replacement attachment list for the queued message. Omitted =
   * text-only edit that leaves attachments untouched.
   */
  readonly edit?: {
    readonly messageId: MessageId;
    readonly attachments: ReadonlyArray<ChatAttachment | UploadChatAttachment>;
    readonly context?: import("@t3tools/contracts/single-server").OrchestrationMessageContext;
  };
}

const allocateCommandId = Effect.fn("ServerCommands.allocateCommandId")(function* (
  input: CommandMetadata,
) {
  if (input.commandId !== undefined) return input.commandId;
  const random = yield* SecureRandom.SecureRandom;
  return CommandId.make(yield* random.uuidV4());
});

const dispatch = (command: OrchestrationV2Command) =>
  request(ORCHESTRATION_V2_WS_METHODS.dispatchCommand, command);

// Only operations backed by command receipts opt in. A local RpcUnavailableError
// (including a deadline) is not evidence that the protocol lost the socket.
const isRpcClientError = Schema.is(RpcClientError.RpcClientError);
const MAX_LOST_TRANSPORT_RESENDS = 2;
const MESSAGE_DISPATCH_TIMEOUT_MS = 60_000;
const MESSAGE_CONFIRMATION_WINDOW_MS = 5_000;

const resendAfterSocketLoss = Effect.fn("ServerCommands.resendAfterSocketLoss")(function* <
  A,
  E,
  R,
  B = never,
  F = never,
  S = never,
>(attempt: Effect.Effect<A, E, R>, verify?: Effect.Effect<B, F, S>) {
  const supervisor = yield* ServerConnection;
  for (let resends = 0; ; resends += 1) {
    const attemptSession = yield* SubscriptionRef.get(supervisor.session);
    const exit = yield* Effect.exit(attempt);
    if (Exit.isSuccess(exit)) return exit.value;
    // Closing the session interrupts the request, which can beat the protocol error.
    const lostTransport =
      Cause.hasInterruptsOnly(exit.cause) ||
      exit.cause.reasons.some((reason) => reason._tag === "Fail" && isRpcClientError(reason.error));
    const exhausted = resends >= MAX_LOST_TRANSPORT_RESENDS;
    if (!lostTransport || (exhausted && !verify)) return yield* exit;
    const replacement = yield* Effect.raceFirst(
      SubscriptionRef.changes(supervisor.session).pipe(
        Stream.filter(
          (session) =>
            Option.isSome(session) &&
            !(Option.isSome(attemptSession) && session.value === attemptSession.value),
        ),
        Stream.runHead,
      ),
      SubscriptionRef.changes(supervisor.state).pipe(
        Stream.filter((state) => state.phase === "available" || state.phase === "blocked"),
        Stream.runHead,
        Effect.as(Option.none()),
      ),
    );
    if (Option.isNone(replacement) || exhausted) {
      if (verify) return yield* verify;
      return yield* exit;
    }
  }
});

const getProjection = (threadId: ThreadId) =>
  request(ORCHESTRATION_V2_WS_METHODS.getThreadProjection, { threadId });

const sendMessage = Effect.fn("ServerCommands.sendMessage")(function* <A, E, R>(
  attempt: Effect.Effect<A, E, R>,
  threadId: ThreadId,
  messageId: MessageId,
  resend: boolean,
) {
  const unconfirmed = () =>
    Effect.fail(
      new RpcUnavailableError({
        message: m(msg("Delivery is unconfirmed. Check the chat before sending again.")),
      }),
    );
  // A bounded projection can prove acceptance, never rejection. Match the user
  // message in the target chat, not a local optimistic row or another turn.
  const verify = getProjection(threadId).pipe(
    Effect.map(
      (projection) =>
        projection.thread.id === threadId &&
        projection.messages.some(
          (message) =>
            message.id === messageId && message.threadId === threadId && message.role === "user",
        ),
    ),
    Effect.orElseSucceed(() => false),
    // Closing a second socket can interrupt the lookup itself.
    Effect.catchCauseIf(Cause.hasInterruptsOnly, () => Effect.succeed(false)),
    Effect.flatMap((found) =>
      found ? Effect.succeed({ confirmedMessageId: messageId }) : unconfirmed(),
    ),
  );
  const send = resend ? resendAfterSocketLoss(attempt, verify) : attempt;
  // A healthy socket can lose just the reply. Allow a read in the last five
  // seconds, but keep listening for the original answer until the deadline.
  return yield* Effect.raceFirst(
    send,
    verify.pipe(
      Effect.delay(MESSAGE_DISPATCH_TIMEOUT_MS - MESSAGE_CONFIRMATION_WINDOW_MS),
      Effect.catch(() => Effect.never),
    ),
  ).pipe(Effect.timeoutOrElse({ duration: MESSAGE_DISPATCH_TIMEOUT_MS, orElse: unconfirmed }));
});

const dispatchMessage = (
  command: Extract<OrchestrationV2Command, { type: "message.dispatch" }>,
  resend: boolean,
) => sendMessage(dispatch(command), command.threadId, command.messageId, resend);

const persistAttachments = Effect.fn("ServerCommands.persistAttachments")(function* (
  threadId: ThreadId,
  messageId: MessageId,
  attachments: ReadonlyArray<ChatAttachment | UploadChatAttachment>,
) {
  const stored = attachments.filter(
    (attachment): attachment is ChatAttachment => !("dataUrl" in attachment),
  );
  const uploads = attachments.filter(
    (attachment): attachment is UploadChatAttachment => "dataUrl" in attachment,
  );
  if (uploads.length === 0) return stored;
  const result = yield* request(WS_METHODS.assetsPersistChatAttachments, {
    threadId,
    messageId,
    attachments: uploads,
  });
  if (stored.length === 0) return result.attachments;
  const byUpload = new Map(
    uploads.map((attachment, index) => [attachment, result.attachments[index]]),
  );
  return attachments.flatMap((attachment) => {
    if (!("dataUrl" in attachment)) return [attachment];
    const persisted = byUpload.get(attachment);
    return persisted === undefined ? [] : [persisted];
  });
});

const mutateProject = Effect.fn("ServerCommands.mutateProject")(function* (
  mutation:
    | {
        readonly type: "project.create";
        readonly commandId: CommandId;
        readonly projectId: ProjectId;
        readonly title: string;
        readonly workspaceRoot: string;
        readonly createWorkspaceRootIfMissing?: boolean;
        readonly defaultModelSelection?: ModelSelection | null;
        readonly scripts?: ReadonlyArray<ProjectScript>;
        readonly trackedFolders?: ReadonlyArray<ProjectTrackedFolder>;
      }
    | {
        readonly type: "project.update";
        readonly commandId: CommandId;
        readonly projectId: ProjectId;
        readonly title?: string;
        readonly workspaceRoot?: string;
        readonly defaultModelSelection?: ModelSelection | null;
        readonly scripts?: ReadonlyArray<ProjectScript>;
        readonly trackedFolders?: ReadonlyArray<ProjectTrackedFolder>;
        readonly trackFolders?: ReadonlyArray<ProjectTrackedFolder>;
        readonly untrackFolders?: ReadonlyArray<string>;
      }
    | {
        readonly type: "project.delete";
        readonly commandId: CommandId;
        readonly projectId: ProjectId;
        readonly force?: boolean;
      },
) {
  return yield* request(WS_METHODS.projectsMutate, mutation);
});

export const createProject = Effect.fn("ServerCommands.createProject")(function* (
  input: CreateProjectInput,
) {
  return yield* mutateProject({
    type: "project.create",
    commandId: yield* allocateCommandId(input),
    projectId: input.projectId,
    title: input.title,
    workspaceRoot: input.workspaceRoot,
    ...(input.createWorkspaceRootIfMissing === undefined
      ? {}
      : { createWorkspaceRootIfMissing: input.createWorkspaceRootIfMissing }),
    ...(input.defaultModelSelection === undefined
      ? {}
      : { defaultModelSelection: input.defaultModelSelection }),
    ...(input.scripts === undefined ? {} : { scripts: input.scripts }),
    ...(input.trackedFolders === undefined ? {} : { trackedFolders: input.trackedFolders }),
  });
});

export const updateProject = Effect.fn("ServerCommands.updateProject")(function* (
  input: UpdateProjectInput,
) {
  return yield* mutateProject({
    type: "project.update",
    commandId: yield* allocateCommandId(input),
    projectId: input.projectId,
    ...(input.title === undefined ? {} : { title: input.title }),
    ...(input.workspaceRoot === undefined ? {} : { workspaceRoot: input.workspaceRoot }),
    ...(input.defaultModelSelection === undefined
      ? {}
      : { defaultModelSelection: input.defaultModelSelection }),
    ...(input.autoPull === undefined ? {} : { autoPull: input.autoPull }),
    ...(input.projectIcon === undefined ? {} : { projectIcon: input.projectIcon }),
    ...(input.faviconPath === undefined ? {} : { faviconPath: input.faviconPath }),
    ...(input.defaultThreadEnvMode === undefined
      ? {}
      : { defaultThreadEnvMode: input.defaultThreadEnvMode }),
    ...(input.scripts === undefined ? {} : { scripts: input.scripts }),
    ...(input.trackedFolders === undefined ? {} : { trackedFolders: input.trackedFolders }),
    ...(input.trackFolders === undefined ? {} : { trackFolders: input.trackFolders }),
    ...(input.untrackFolders === undefined ? {} : { untrackFolders: input.untrackFolders }),
    ...(input.pinned === undefined ? {} : { pinned: input.pinned }),
    ...(input.archived === undefined ? {} : { archived: input.archived }),
  });
});

export const deleteProject = Effect.fn("ServerCommands.deleteProject")(function* (
  input: DeleteProjectInput,
) {
  return yield* mutateProject({
    type: "project.delete",
    commandId: yield* allocateCommandId(input),
    projectId: input.projectId,
    ...(input.force === undefined ? {} : { force: input.force }),
  });
});

export const createThread = Effect.fn("ServerCommands.createThread")(function* (
  input: CreateThreadInput,
) {
  return yield* dispatch({
    type: "thread.create",
    commandId: yield* allocateCommandId(input),
    createdBy: "user",
    creationSource: input.creationSource ?? "web",
    threadId: input.threadId,
    projectId: input.projectId,
    title: input.title,
    modelSelection: input.modelSelection,
    runtimeMode: input.runtimeMode,
    interactionMode: input.interactionMode,
    branch: input.branch,
    worktreePath: input.worktreePath,
  });
});

function simpleThreadCommand(
  type: "thread.archive" | "thread.unarchive" | "thread.settle" | "thread.pin" | "thread.unpin",
  input: ThreadCommandInput,
) {
  return allocateCommandId(input).pipe(
    Effect.flatMap((commandId) => dispatch({ type, commandId, threadId: input.threadId })),
  );
}

export const deleteThread = Effect.fn("ServerCommands.deleteThread")(function* (
  input: DeleteThreadInput,
) {
  return yield* dispatch({
    type: "thread.delete",
    commandId: yield* allocateCommandId(input),
    threadId: input.threadId,
    ...(input.onlyIfUnused === undefined ? {} : { onlyIfUnused: input.onlyIfUnused }),
  });
});

export const archiveThread = Effect.fn("ServerCommands.archiveThread")(function* (
  input: ArchiveThreadInput,
) {
  return yield* simpleThreadCommand("thread.archive", input);
});

export const unarchiveThread = Effect.fn("ServerCommands.unarchiveThread")(function* (
  input: UnarchiveThreadInput,
) {
  return yield* simpleThreadCommand("thread.unarchive", input);
});

export const settleThread = Effect.fn("ServerCommands.settleThread")(function* (
  input: SettleThreadInput,
) {
  return yield* simpleThreadCommand("thread.settle", input);
});

export const pinThread = Effect.fn("ServerCommands.pinThread")(function* (input: PinThreadInput) {
  const commandId = yield* allocateCommandId(input);
  return yield* dispatch({
    type: "thread.pin",
    commandId,
    threadId: input.threadId,
    ...(input.orderKey === undefined ? {} : { orderKey: input.orderKey }),
  });
});

export interface SetThreadAutoSettleInput extends ThreadCommandInput {
  readonly enabled: boolean;
}
export const setThreadAutoSettle = Effect.fn("ServerCommands.setThreadAutoSettle")(function* (
  input: SetThreadAutoSettleInput,
) {
  return yield* dispatch({
    type: "thread.auto-settle.set",
    commandId: yield* allocateCommandId(input),
    threadId: input.threadId,
    enabled: input.enabled,
  });
});

export const reorderPinnedThread = Effect.fn("ServerCommands.reorderPinnedThread")(function* (
  input: ReorderPinnedThreadInput,
) {
  const commandId = yield* allocateCommandId(input);
  return yield* dispatch({
    type: "thread.pin.reorder",
    commandId,
    threadId: input.threadId,
    orderKey: input.orderKey,
  });
});

export const reorderActiveThread = Effect.fn("ServerCommands.reorderActiveThread")(function* (
  input: ReorderActiveThreadInput,
) {
  return yield* dispatch({
    type: "thread.active.reorder",
    commandId: yield* allocateCommandId(input),
    threadId: input.threadId,
    orderKey: input.orderKey,
  });
});

export const unpinThread = Effect.fn("ServerCommands.unpinThread")(function* (
  input: UnpinThreadInput,
) {
  return yield* simpleThreadCommand("thread.unpin", input);
});

export const unsettleThread = Effect.fn("ServerCommands.unsettleThread")(function* (
  input: UnsettleThreadInput,
) {
  return yield* dispatch({
    type: "thread.unsettle",
    commandId: yield* allocateCommandId(input),
    threadId: input.threadId,
    reason: input.reason,
    ...(input.restoreUnsettledAt === undefined
      ? {}
      : { restoreUnsettledAt: input.restoreUnsettledAt }),
  });
});

export const snoozeThread = Effect.fn("ServerCommands.snoozeThread")(function* (
  input: SnoozeThreadInput,
) {
  return yield* dispatch({
    type: "thread.snooze",
    commandId: yield* allocateCommandId(input),
    threadId: input.threadId,
    snoozedUntil: input.snoozedUntil,
  });
});

export const unsnoozeThread = Effect.fn("ServerCommands.unsnoozeThread")(function* (
  input: UnsnoozeThreadInput,
) {
  return yield* dispatch({
    type: "thread.unsnooze",
    commandId: yield* allocateCommandId(input),
    threadId: input.threadId,
    reason: input.reason,
  });
});

export const visitThread = Effect.fn("ServerCommands.visitThread")(function* (
  input: VisitThreadInput,
) {
  return yield* dispatch({
    type: "thread.visit",
    commandId: yield* allocateCommandId(input),
    threadId: input.threadId,
    visitedAt: input.visitedAt,
    ...(input.opened ? { opened: true } : {}),
    ...(input.searchQuery ? { searchQuery: input.searchQuery } : {}),
  });
});

export const markThreadUnread = Effect.fn("ServerCommands.markThreadUnread")(function* (
  input: MarkThreadUnreadInput,
) {
  return yield* dispatch({
    type: "thread.mark-unread",
    commandId: yield* allocateCommandId(input),
    threadId: input.threadId,
  });
});

export const updateThreadMetadata = Effect.fn("ServerCommands.updateThreadMetadata")(function* (
  input: UpdateThreadMetadataInput,
) {
  const commandId = yield* allocateCommandId(input);
  let result = null;
  if (
    input.title !== undefined ||
    input.branch !== undefined ||
    input.worktreePath !== undefined ||
    input.regenerateTitle !== undefined ||
    input.limitRecovery !== undefined
  ) {
    result = yield* dispatch({
      type: "thread.metadata.update",
      ...(input.limitRecovery === undefined ? {} : { limitRecovery: input.limitRecovery }),
      commandId,
      threadId: input.threadId,
      ...(input.title === undefined ? {} : { title: input.title }),
      ...(input.branch === undefined ? {} : { branch: input.branch }),
      ...(input.worktreePath === undefined ? {} : { worktreePath: input.worktreePath }),
      ...(input.expectedEmpty === true ? { expectedEmpty: true } : {}),
      ...(input.regenerateTitle === undefined ? {} : { regenerateTitle: input.regenerateTitle }),
    });
  }
  if (input.modelSelection !== undefined) {
    result = yield* dispatch({
      type: "thread.model-selection.set",
      commandId: result === null ? commandId : CommandId.make(`${commandId}:model-selection`),
      threadId: input.threadId,
      modelSelection: input.modelSelection,
    });
  }
  return result ?? { sequence: 0 };
});

export const setThreadRuntimeMode = Effect.fn("ServerCommands.setThreadRuntimeMode")(function* (
  input: SetThreadRuntimeModeInput,
) {
  return yield* dispatch({
    type: "thread.runtime-mode.set",
    commandId: yield* allocateCommandId(input),
    threadId: input.threadId,
    runtimeMode: input.runtimeMode,
  });
});

export const setThreadInteractionMode = Effect.fn("ServerCommands.setThreadInteractionMode")(
  function* (input: SetThreadInteractionModeInput) {
    return yield* dispatch({
      type: "thread.interaction-mode.set",
      commandId: yield* allocateCommandId(input),
      threadId: input.threadId,
      interactionMode: input.interactionMode,
    });
  },
);

// Servers without native resume dispatch command.text verbatim; newer ones clear
// it when manualContinuationOfRunId is set.
const MANUAL_CONTINUATION_FALLBACK_TEXT = "Continue where you left off.";

export const startThreadTurn = Effect.fn("ServerCommands.startThreadTurn")(function* (
  input: StartThreadTurnInput,
) {
  const commandId = yield* allocateCommandId(input);
  const attachments = yield* persistAttachments(
    input.threadId,
    input.message.messageId,
    input.message.attachments,
  );
  const context = remapComposerContextAttachments(
    input.message.context,
    input.message.attachments,
    attachments,
  );
  const resend = input.resendAfterSocketLoss ?? true;
  const bootstrap = input.bootstrap?.createThread;
  if (bootstrap !== undefined) {
    const thread = bootstrap;
    const workspaceStrategy = { type: "root" as const };
    const launch = request(ORCHESTRATION_V2_WS_METHODS.launchThread, {
      commandId,
      creationSource: input.creationSource ?? "web",
      threadId: input.threadId,
      ...(bootstrap === undefined ? { reuseExistingThread: true } : {}),
      projectId: thread.projectId,
      title: input.titleSeed ?? thread.title,
      generateTitle: input.titleSeed !== undefined,
      modelSelection: input.modelSelection ?? thread.modelSelection,
      runtimeMode: input.runtimeMode,
      interactionMode: input.interactionMode,
      workspaceStrategy,
      initialMessage: {
        messageId: input.message.messageId,
        text: input.message.text,
        ...(context ? { context } : {}),
        attachments,
      },
    });
    return yield* sendMessage(launch, input.threadId, input.message.messageId, resend);
  }

  const requestedMode = input.dispatchMode ?? "auto";
  if (requestedMode === "start") {
    return yield* dispatchMessage(
      {
        type: "message.dispatch",
        commandId,
        createdBy: "user",
        creationSource: input.creationSource ?? "web",
        threadId: input.threadId,
        messageId: input.message.messageId,
        ...(input.manualContinuationOfRunId === undefined
          ? {}
          : { manualContinuationOfRunId: input.manualContinuationOfRunId }),
        text:
          input.manualContinuationOfRunId !== undefined &&
          input.message.text.trim().length === 0 &&
          attachments.length === 0
            ? MANUAL_CONTINUATION_FALLBACK_TEXT
            : input.message.text,
        ...(context ? { context } : {}),
        ...(input.message.idleCompaction === undefined
          ? {}
          : { idleCompaction: input.message.idleCompaction }),
        attachments,
        ...(input.modelSelection === undefined ? {} : { modelSelection: input.modelSelection }),
        ...(input.sourceProposedPlan === undefined
          ? {}
          : { sourcePlanRef: input.sourceProposedPlan }),
        ...(input.freshContext ? { freshContext: true } : {}),
        dispatchMode: { type: "start_immediately" },
      },
      resend,
    );
  }

  const dispatchMode =
    requestedMode === "queue"
      ? ({ type: "queue_after_active" } as const)
      : ({ type: "start_immediately" } as const);
  return yield* dispatchMessage(
    {
      type: "message.dispatch",
      commandId,
      createdBy: "user",
      creationSource: input.creationSource ?? "web",
      threadId: input.threadId,
      messageId: input.message.messageId,
      text: input.message.text,
      ...(context ? { context } : {}),
      ...(input.message.idleCompaction === undefined
        ? {}
        : { idleCompaction: input.message.idleCompaction }),
      attachments,
      ...(input.titleSeed === undefined ? {} : { titleSeed: input.titleSeed }),
      ...(input.modelSelection === undefined ? {} : { modelSelection: input.modelSelection }),
      ...(input.sourceProposedPlan === undefined
        ? {}
        : { sourcePlanRef: input.sourceProposedPlan }),
      ...(input.freshContext ? { freshContext: true } : {}),
      ...(requestedMode !== "queue" ? { deliveryIntent: requestedMode } : {}),
      dispatchMode,
    },
    resend,
  );
});

export const interruptThreadTurn = Effect.fn("ServerCommands.interruptThreadTurn")(function* (
  input: InterruptThreadTurnInput,
) {
  let threadId = input.threadId;
  if (input.subagentId !== undefined) {
    const projection = yield* getProjection(input.threadId);
    const subagent = projection.subagents.find((agent) => agent.id === input.subagentId);
    if (subagent?.origin === "app_owned" && subagent.childThreadId !== null) {
      // The parent ends the task even when its child lost track of it. Older
      // servers reject this for app-owned tasks, so the child stop below still runs.
      if (subagent.runId !== null) {
        yield* dispatch({
          type: "subagent.stop",
          commandId: yield* allocateCommandId({}),
          threadId: input.threadId,
          runId: subagent.runId,
          subagentId: subagent.id,
        }).pipe(Effect.ignore);
      }
      threadId = subagent.childThreadId;
    } else {
      if (subagent?.runId == null) return { sequence: 0 };
      return yield* dispatch({
        type: "subagent.stop",
        commandId: yield* allocateCommandId(input),
        threadId: input.threadId,
        runId: subagent.runId,
        subagentId: subagent.id,
      });
    }
  }
  // A run named by the caller belongs to the parent, not the rerouted child.
  let runId =
    threadId === input.threadId ? (input.runId ?? (input.turnId as RunId | undefined)) : undefined;
  if (runId === undefined) {
    const config = yield* getInitialServerConfig();
    if (config.environment.capabilities.threadStop === true) {
      // A paginated projection can omit commands still running from earlier turns.
      return yield* dispatch({
        type: "thread.stop",
        commandId: yield* allocateCommandId(input),
        threadId,
      });
    }
  }
  if (runId === undefined) {
    const projection = yield* getProjection(threadId);
    runId = projection.runs.findLast(
      (run) =>
        run.status === "preparing" ||
        run.status === "starting" ||
        run.status === "running" ||
        run.status === "waiting",
    )?.id;
    if (runId === undefined) {
      const latestRun = projection.runs.at(-1);
      if (
        derivePendingBackgroundWork({
          latestRun,
          providerThreads: projection.providerThreads,
          turnItems: projection.turnItems,
          activeProviderThreadId: projection.thread.activeProviderThreadId,
          runs: projection.runs,
        }).length > 0
      ) {
        runId = latestRun?.id;
      }
    }
  }

  if (runId === undefined) return { sequence: 0 };
  return yield* dispatch({
    type: "run.interrupt",
    commandId: yield* allocateCommandId(input),
    threadId,
    runId,
    holdQueue: true,
  });
});

export const respondToThreadApproval = Effect.fn("ServerCommands.respondToThreadApproval")(
  function* (input: RespondToThreadApprovalInput) {
    return yield* dispatch({
      type: "runtime-request.respond",
      commandId: yield* allocateCommandId(input),
      threadId: input.threadId,
      requestId: input.requestId,
      decision: input.decision,
      ...(input.feedback === undefined ? {} : { feedback: input.feedback }),
    });
  },
);

export const respondToThreadUserInput = Effect.fn("ServerCommands.respondToThreadUserInput")(
  function* (input: RespondToThreadUserInputInput) {
    return yield* dispatch({
      type: "runtime-request.respond",
      commandId: yield* allocateCommandId(input),
      threadId: input.threadId,
      requestId: input.requestId,
      answers: input.answers,
      ...(input.attachmentsByQuestionId === undefined
        ? {}
        : { attachmentsByQuestionId: input.attachmentsByQuestionId }),
    });
  },
);

export const dismissThreadUserInput = Effect.fn("ServerCommands.dismissThreadUserInput")(function* (
  input: DismissThreadUserInputInput,
) {
  return yield* dispatch({
    type: "thread.user-input.dismiss",
    commandId: yield* allocateCommandId(input),
    threadId: input.threadId,
    requestId: input.requestId,
  });
});

export class CheckpointFileRestorationUnavailableError extends Schema.TaggedError<
  CheckpointFileRestorationUnavailableError,
  { readonly brand: unique symbol }
>()("CheckpointFileRestorationUnavailableError", { threadId: ThreadId }) {
  override get message(): string {
    return "File restoration is unavailable; request conversation rollback explicitly.";
  }
}

export const revertThreadCheckpoint = Effect.fn("ServerCommands.revertThreadCheckpoint")(function* (
  input: RevertThreadCheckpointInput,
) {
  if (input.restoreFiles !== false)
    return yield* new CheckpointFileRestorationUnavailableError({ threadId: input.threadId });
  if (input.checkpointId !== undefined && input.scopeId !== undefined) {
    return yield* dispatch({
      type: "checkpoint.rollback",
      restoreFiles: false,
      commandId: yield* allocateCommandId(input),
      threadId: input.threadId,
      scopeId: CheckpointScopeId.make(input.scopeId),
      checkpointId: CheckpointId.make(input.checkpointId),
    });
  }
  const projection = yield* getProjection(input.threadId);
  // A tracked repository's baseline also sits at ordinal zero; it follows the thread's rewind.
  const checkpoint =
    projection.checkpoints.find(
      (candidate) => candidate.id === input.checkpointId && candidate.scopeId === input.scopeId,
    ) ??
    projection.checkpoints.findLast((candidate) =>
      input.turnCount === 0
        ? candidate.ordinalWithinScope === 0 && candidate.appRunOrdinal === null
        : candidate.appRunOrdinal === input.turnCount,
    );
  if (
    checkpoint === undefined ||
    // Missing or failed snapshots support conversation rewind only.
    (checkpoint.status !== "ready" &&
      !(input.restoreFiles === false && checkpoint.status !== "stale"))
  ) {
    const target =
      input.checkpointId === undefined
        ? `run ordinal ${input.turnCount ?? "unknown"}`
        : `checkpoint ${input.checkpointId}`;
    return yield* new OrchestrationV2CheckpointUnavailableError({
      threadId: input.threadId,
      target,
    });
  }
  return yield* dispatch({
    type: "checkpoint.rollback",
    restoreFiles: false,
    commandId: yield* allocateCommandId(input),
    threadId: input.threadId,
    scopeId: checkpoint.scopeId,
    checkpointId: checkpoint.id,
  });
});

export const stopThreadSession = Effect.fn("ServerCommands.stopThreadSession")(function* (
  input: StopThreadSessionInput,
) {
  const projection = yield* getProjection(input.threadId);
  const commandId = yield* allocateCommandId(input);
  let result = { sequence: 0 };
  for (const session of projection.providerSessions) {
    result = yield* dispatch({
      type: "provider-session.detach",
      commandId: CommandId.make(`${commandId}:detach:${session.id}`),
      threadId: input.threadId,
      providerSessionId: session.id,
      reason: "client-requested",
    });
  }
  return result;
});

export const forkThreadFromRun = Effect.fn("ServerCommands.forkThreadFromRun")(function* (
  input: ForkThreadFromRunInput,
) {
  return yield* dispatch({
    type: "thread.fork",
    commandId: yield* allocateCommandId(input),
    createdBy: "user",
    creationSource: input.creationSource ?? "web",
    sourceThreadId: input.sourceThreadId,
    targetThreadId: input.targetThreadId,
    sourcePoint: { type: "run", runId: input.runId },
    ...(input.title === undefined ? {} : { title: input.title }),
  });
});

/** Forks the thread's latest stable point into a hidden side chat; works while it runs. */
export const forkSideChat = Effect.fn("ServerCommands.forkSideChat")(function* (
  input: ForkSideChatInput,
) {
  return yield* dispatch({
    type: "thread.fork",
    commandId: yield* allocateCommandId(input),
    createdBy: "user",
    creationSource: input.creationSource ?? "web",
    sourceThreadId: input.sourceThreadId,
    targetThreadId: input.targetThreadId,
    sourcePoint: { type: "latest_stable" },
    sideChat: true,
    ...(input.title === undefined ? {} : { title: input.title }),
  });
});

export const mergeThreadBack = Effect.fn("ServerCommands.mergeThreadBack")(function* (
  input: MergeThreadBackInput,
) {
  return yield* dispatch({
    type: "thread.merge_back",
    commandId: yield* allocateCommandId(input),
    createdBy: "user",
    creationSource: input.creationSource ?? "web",
    sourceThreadId: input.sourceThreadId,
    targetThreadId: input.targetThreadId,
    sourcePoint: { type: "run", runId: input.runId },
  });
});

export const resumeThreadQueue = Effect.fn("ServerCommands.resumeThreadQueue")(function* (
  input: ResumeThreadQueueInput,
) {
  return yield* resendAfterSocketLoss(
    dispatch({
      ...(input.runId === undefined
        ? { type: "queue.resume" as const }
        : { type: "queued-run.start" as const, runId: input.runId }),
      commandId: yield* allocateCommandId(input),
      threadId: input.threadId,
    }),
  );
});

export const promoteQueuedRun = Effect.fn("ServerCommands.promoteQueuedRun")(function* (
  input: PromoteQueuedRunInput,
) {
  return yield* resendAfterSocketLoss(
    dispatch({
      type: "queued-message.promote-to-steer",
      commandId: yield* allocateCommandId(input),
      threadId: input.threadId,
      queuedRunId: input.queuedRunId,
      targetRunId: input.targetRunId,
    }),
  );
});

export const cancelQueuedRun = Effect.fn("ServerCommands.cancelQueuedRun")(function* (
  input: CancelQueuedRunInput,
) {
  return yield* dispatch({
    type: "queued-run.cancel",
    commandId: yield* allocateCommandId(input),
    threadId: input.threadId,
    runId: input.runId,
  });
});

export const retryWorkspacePreparation = Effect.fn("ServerCommands.retryWorkspacePreparation")(
  function* (input: RetryWorkspacePreparationInput) {
    return yield* dispatch({
      type: "prepared-run.retry",
      commandId: yield* allocateCommandId(input),
      threadId: input.threadId,
      runId: input.runId,
    });
  },
);

export const editQueuedRun = Effect.fn("ServerCommands.editQueuedRun")(function* (
  input: EditQueuedRunInput,
) {
  const attachments =
    input.edit === undefined
      ? undefined
      : yield* persistAttachments(input.threadId, input.edit.messageId, input.edit.attachments);
  return yield* dispatch({
    type: "queued-run.edit",
    commandId: yield* allocateCommandId(input),
    threadId: input.threadId,
    runId: input.runId,
    text: input.text,
    ...(input.modelSelection ? { modelSelection: input.modelSelection } : {}),
    ...(attachments === undefined ? {} : { attachments }),
    ...(input.edit?.context && attachments
      ? {
          context: remapComposerContextAttachments(
            input.edit.context,
            input.edit.attachments,
            attachments,
          ),
        }
      : {}),
  });
});
