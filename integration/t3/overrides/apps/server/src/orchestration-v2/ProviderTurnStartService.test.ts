import { manageContext } from "../paperkite/integration/ChatContext.ts";
import { makeStore } from "@paperkite/core/DocumentStore";
import * as SqlClient from "effect/sql/SqlClient";
import { applicationContext, saveApplication } from "../paperkite/integration/Applications.ts";
import {
  serializeAssistantCitation,
  expandAssistantCitationsForProvider,
} from "@t3tools/shared/single-server/assistantCitations";
import { expect, it, vi } from "vite-plus/test";
import { it as effectIt } from "@effect/vitest";
import {
  CheckpointScopeId,
  CommandId,
  ContextHandoffId,
  ContextTransferId,
  MessageId,
  NodeId,
  ProviderSessionId,
  ProviderThreadId,
  ProviderTurnId,
  ProviderDriverKind,
  ProviderInstanceId,
  ProviderSetupError,
  RunAttemptId,
  RunId,
  ScheduledTaskId,
  ThreadId,
  TurnItemId,
  ProjectId,
  PROVIDER_SEND_TURN_MAX_INPUT_CHARS,
} from "@t3tools/contracts";
import {
  type OrchestrationV2ThreadProjection,
  OrchestrationV2DomainEvent,
} from "@t3tools/contracts/single-server";
import * as Cause from "effect/Cause";
import * as DateTime from "effect/DateTime";
import * as Deferred from "effect/Deferred";
import * as Effect from "effect/Effect";
import * as Fiber from "effect/Fiber";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as Schema from "effect/Schema";
import * as Stream from "effect/Stream";
import * as TestClock from "effect/testing/TestClock";

import * as McpAppModelContext from "../mcpApps/McpAppModelContext.ts";
import * as PreviewAgentActivity from "../preview/PreviewAgentActivity.ts";
import * as ProviderEventIngestor from "./ProviderEventIngestor.ts";
import * as ProviderAuthService from "../provider/ProviderAuthService.ts";
import * as ServerSettings from "../serverSettings.ts";
import * as ContextHandoffService from "./ContextHandoffService.ts";
import { withInlineContext } from "./ContextHandoffDelivery.ts";
import * as EventSink from "./EventSink.ts";
import * as SqlitePersistence from "../persistence/ProductSqlite.ts";
import * as EffectOutbox from "./EffectOutbox.ts";
import * as EffectWorker from "./EffectWorker.ts";
import * as CheckpointRollbackService from "./CheckpointRollbackService.ts";
import * as ProviderTurnControlService from "./ProviderTurnControlService.ts";
import * as RunFinalizationService from "./RunFinalizationService.ts";
import * as RuntimeRequestService from "./RuntimeRequestService.ts";
import * as ThreadCommandExecutor from "./ThreadCommandExecutor.ts";
import * as ThreadManagementService from "./ThreadManagementService.ts";
import * as ThreadTitleRegenerationService from "./ThreadTitleRegenerationService.ts";
import * as IdAllocator from "@t3tools/provider-core/server/IdAllocator";
import { CodexProviderCapabilitiesV2 } from "./Adapters/CodexAdapterV2.ts";
import * as ProjectionStore from "./ProjectionStore.ts";
import * as ProviderAdapter from "@t3tools/provider-core/server/single-server/ProviderAdapter";
import * as ProviderSessionManager from "./ProviderSessionManager.ts";
import * as ProviderTurnStart from "./ProviderTurnStartService.ts";
import * as RunExecutionService from "./RunExecutionService.ts";
import * as ProviderUsageAnalytics from "../telemetry/ProviderUsageAnalytics.ts";
import * as RuntimePolicy from "./RuntimePolicy.ts";
import * as TurnItemPositionStore from "./TurnItemPositionStore.ts";

const isDomainEvent = Schema.is(OrchestrationV2DomainEvent);

function makeLocalCommandHarness(input: {
  readonly applicationId?: string;
  readonly chatId?: string;
  readonly generalChat?: boolean;
  readonly text: string;
  readonly manualContinuation?: boolean;
  readonly nativeResumeUnsupported?: boolean;
  readonly steeringRestart?: boolean;
  readonly nativeGoals?: boolean;
  readonly canForkWhileSourceRunning?: boolean;
  readonly exposesNativeTurnId?: boolean;
  readonly goalDriver?: "opencode" | "antigravity";
  readonly previousNativeSession?: boolean;
  readonly previousMessages?: ReadonlyArray<string>;
  readonly createdBy?: "agent" | "system";
  readonly scheduledTaskId?: ScheduledTaskId;
  readonly logoutFailure?: string;
  readonly openFailure?: unknown;
  readonly ensureThreadFailure?: unknown;
  readonly historyReadFailureAfterFallback?: unknown;
  readonly resumeFailure?: ProviderAdapter.ProviderAdapterV2Error;
  readonly interruptOpen?: boolean;
  readonly interruptRunBeforeOpenFailure?: boolean;
  readonly writeFailure?: unknown;
  readonly failReadsAfterRunning?: boolean;
  readonly missingProviderSession?: boolean;
  readonly recoveryReadFailure?: string;
  readonly previousTurn?: {
    readonly runStatus: "failed" | "completed" | "interrupted";
    readonly turnStatus: "running" | "completed" | "interrupted";
    readonly differentThread?: boolean;
    readonly liveSession?: boolean;
    readonly interruptFailure?: boolean;
    readonly interruptCurrentRun?: boolean;
    /** Puts the running turn on an attempt a steering restart superseded. */
    readonly supersededTurn?: boolean;
  };
  /**
   * A side chat whose context targets this run, an earlier run that failed or was cancelled before
   * the provider, or an earlier run that delivered it. `nativeForkFrom` plans a native fork of the
   * parent. `switchedProvider` puts the earlier run and its context on another provider thread.
   */
  readonly sideChat?: {
    readonly contextRun: "current" | "failed" | "cancelled" | "delivered";
    readonly unsentResume?: boolean;
    readonly repeatedResume?: boolean;
    readonly acceptedResume?: boolean;
    readonly restartedResume?: boolean;
    readonly nativeForkFrom?: "idle" | "busy";
    readonly sourceBoundary?: "native" | "synthetic";
    readonly sourceRolledBack?: boolean;
    readonly switchedProvider?: boolean;
    readonly threadRuntimeMode?: OrchestrationV2ThreadProjection["thread"]["runtimeMode"];
  };
}) {
  const settledRuns: Array<string> = [];
  const now = DateTime.makeUnsafe("2026-09-04T12:00:00Z");
  const threadId = ThreadId.make(input.chatId ?? "thread-native-account-command");
  const runId = RunId.make("run-native-account-command");
  const rootNodeId = NodeId.make("root-native-account-command");
  const attemptId = RunAttemptId.make("attempt-native-account-command");
  const providerThreadId = ProviderThreadId.make("new-provider-thread");
  const providerSessionId = ProviderSessionId.make("new-provider-session");
  const oldProviderThreadId = ProviderThreadId.make("existing-native-provider-thread");
  const oldInstanceId = ProviderInstanceId.make("antigravity-personal");
  const newInstanceId = ProviderInstanceId.make("codex-personal");
  const checkpointScopeId = CheckpointScopeId.make("scope-native-account-command");
  const messageId = MessageId.make("message-native-account-command");
  const run: OrchestrationV2ThreadProjection["runs"][number] = {
    ...(input.manualContinuation ? { manualContinuationOfRunId: RunId.make("stopped-run") } : {}),
    id: runId,
    threadId,
    ordinal: 2,
    providerInstanceId: newInstanceId,
    modelSelection: { instanceId: newInstanceId, model: "gpt-5.4" },
    providerThreadId,
    userMessageId: messageId,
    rootNodeId,
    activeAttemptId: attemptId,
    status: "starting",
    requestedAt: now,
    startedAt: null,
    completedAt: null,
    checkpointId: null,
    contextHandoffId: null,
  };
  const providerThread: OrchestrationV2ThreadProjection["providerThreads"][number] = {
    id: providerThreadId,
    driver: ProviderDriverKind.make(
      input.nativeGoals === undefined ? "codex" : (input.goalDriver ?? "opencode"),
    ),
    providerInstanceId: newInstanceId,
    providerSessionId: input.missingProviderSession === true ? null : providerSessionId,
    appThreadId: threadId,
    ownerNodeId: null,
    nativeThreadRef: null,
    nativeConversationHeadRef: null,
    status: "not_loaded",
    firstRunOrdinal: 2,
    lastRunOrdinal: 2,
    handoffIds: [],
    forkedFrom: null,
    createdAt: now,
    updatedAt: now,
  };
  const message: OrchestrationV2ThreadProjection["messages"][number] = {
    id: messageId,
    threadId,
    runId,
    nodeId: rootNodeId,
    role: "user",
    text: input.text,
    attachments: [],
    streaming: false,
    createdBy: input.createdBy ?? "user",
    creationSource: input.createdBy === undefined ? "web" : "mcp",
    ...(input.scheduledTaskId === undefined ? {} : { scheduledTaskId: input.scheduledTaskId }),
    createdAt: now,
    updatedAt: now,
  };
  let projection: OrchestrationV2ThreadProjection = {
    thread: {
      id: threadId,
      activeProviderThreadId: providerThreadId,
      projectId: ProjectId.make(
        input.applicationId
          ? "application-" + input.applicationId
          : "project-native-account-command",
      ),
      runtimeMode: "full-access",
      interactionMode: "default",
      worktreePath: null,
      lineage: { parentThreadId: null, relationshipToParent: null, rootThreadId: threadId },
    } as OrchestrationV2ThreadProjection["thread"],
    runs: [
      ...(input.previousNativeSession
        ? [
            {
              ...run,
              id: RunId.make("previous-native-run"),
              ordinal: 1,
              status: "completed" as const,
              providerInstanceId: oldInstanceId,
              providerThreadId: oldProviderThreadId,
            },
          ]
        : []),
      run,
    ],
    attempts: [
      {
        id: attemptId,
        runId,
        rootNodeId,
        attemptOrdinal: 1,
        providerInstanceId: newInstanceId,
        providerThreadId,
        providerTurnId: null,
        reason: input.steeringRestart ? "steering_restart" : "initial",
        status: "pending",
        startedAt: null,
        completedAt: null,
      },
    ],
    nodes: [
      {
        id: rootNodeId,
        threadId,
        runId,
        parentNodeId: null,
        rootNodeId,
        kind: "root_turn",
        status: "pending",
        countsForRun: true,
        providerThreadId,
        providerTurnId: null,
        nativeItemRef: null,
        runtimeRequestId: null,
        checkpointScopeId,
        startedAt: null,
        completedAt: null,
      },
    ],
    providerThreads: [
      ...(input.previousNativeSession
        ? [
            {
              ...providerThread,
              id: oldProviderThreadId,
              providerInstanceId: oldInstanceId,
              driver: ProviderDriverKind.make("antigravity"),
              lastRunOrdinal: 1,
              nativeThreadRef: {
                driver: ProviderDriverKind.make("antigravity"),
                nativeId: "existing-session",
                strength: "strong" as const,
              },
            },
          ]
        : []),
      providerThread,
    ],
    messages: [
      ...(input.previousMessages ?? []).map((text, index) => ({
        ...message,
        id: MessageId.make(`previous-message-${index}`),
        text,
      })),
      message,
    ],
    checkpointScopes: [
      {
        id: checkpointScopeId,
        threadId,
        runId,
        nodeId: rootNodeId,
        parentScopeId: null,
        providerThreadId,
        kind: "root_run",
        ordinalWithinParent: 0,
        advancesAppRunCount: true,
        cwd: "/tmp/native-account-command",
        createdAt: now,
      },
    ],
    providerSessions: [],
    providerTurns: [],
    contextHandoffs: [],
    contextTransfers: [],
    turnItems: [],
    visibleTurnItems: [],
    runtimeRequests: [],
    subagents: [],
    plans: [],
    checkpoints: [],
    updatedAt: now,
  };
  const parentThreadId = ThreadId.make("side-chat-parent");
  const parentRunId = RunId.make("side-chat-parent-run");
  const parentProviderThread = {
    ...providerThread,
    id: ProviderThreadId.make("side-chat-parent-provider-thread"),
    appThreadId: parentThreadId,
    nativeThreadRef: {
      driver: providerThread.driver,
      nativeId: "side-chat-parent-native",
      strength: "strong" as const,
    },
  };
  const parentProviderTurn = (ordinal: number, attemptRunId: RunId) => ({
    attempt: {
      ...projection.attempts[0]!,
      id: RunAttemptId.make(`side-chat-parent-attempt-${ordinal}`),
      runId: attemptRunId,
      providerThreadId: parentProviderThread.id,
      status: "completed" as const,
    },
    turn: {
      id: ProviderTurnId.make(`side-chat-parent-turn-${ordinal}`),
      providerThreadId: parentProviderThread.id,
      nodeId: rootNodeId,
      runAttemptId: RunAttemptId.make(`side-chat-parent-attempt-${ordinal}`),
      nativeTurnRef:
        ordinal === 1 && input.sideChat?.sourceBoundary === "synthetic"
          ? null
          : {
              driver: providerThread.driver,
              nativeId: `side-chat-parent-native-turn-${ordinal}`,
              strength: "strong" as const,
            },
      ordinal,
      status: "completed" as const,
      startedAt: now,
      completedAt: now,
    },
  });
  const parentRolledBackRunId = RunId.make("side-chat-parent-rolled-back-run");
  const parentTurns = [
    parentProviderTurn(1, parentRunId),
    parentProviderTurn(2, parentRolledBackRunId),
  ];
  const parentRecords = {
    ...projection,
    thread: { ...projection.thread, id: parentThreadId },
    runs: [
      {
        ...run,
        id: parentRunId,
        threadId: parentThreadId,
        ordinal: 1,
        providerThreadId: parentProviderThread.id,
        activeAttemptId: parentTurns[0]!.attempt.id,
        status:
          input.sideChat?.sourceRolledBack === true
            ? ("rolled_back" as const)
            : ("completed" as const),
        completedAt: now,
      },
      {
        ...run,
        id: parentRolledBackRunId,
        threadId: parentThreadId,
        ordinal: 2,
        providerThreadId: parentProviderThread.id,
        activeAttemptId: parentTurns[1]!.attempt.id,
        status: "rolled_back" as const,
        completedAt: now,
      },
      ...(input.sideChat?.nativeForkFrom === "busy"
        ? [
            {
              ...run,
              id: RunId.make("side-chat-parent-busy-run"),
              threadId: parentThreadId,
              ordinal: 3,
              providerThreadId: parentProviderThread.id,
              status: "running" as const,
            },
          ]
        : []),
    ],
    providerThreads: [parentProviderThread],
    attempts: parentTurns.map(({ attempt }) => attempt),
    providerTurns: parentTurns.map(({ turn }) => turn),
    turnItems: [],
  };
  if (input.sideChat !== undefined) {
    const earlierRunId = RunId.make("side-chat-earlier-run");
    projection = {
      ...projection,
      thread: {
        ...projection.thread,
        runtimeMode: input.sideChat.threadRuntimeMode ?? "full-access",
        lineage: {
          parentThreadId,
          relationshipToParent: "fork",
          rootThreadId: parentThreadId,
          sideChat: true,
        },
      },
      runs:
        input.sideChat.contextRun === "current"
          ? projection.runs
          : [
              {
                ...run,
                id: earlierRunId,
                ordinal: 1,
                userMessageId: MessageId.make("side-chat-earlier-message"),
                activeAttemptId: RunAttemptId.make("side-chat-earlier-attempt"),
                ...(input.sideChat.switchedProvider
                  ? { providerThreadId: oldProviderThreadId }
                  : {}),
                status:
                  input.sideChat.contextRun === "delivered"
                    ? "completed"
                    : input.sideChat.contextRun,
                completedAt: now,
              },
              run,
            ],
      contextTransfers:
        input.sideChat.nativeForkFrom === undefined
          ? []
          : [
              {
                id: ContextTransferId.make("side-chat-fork"),
                type: "fork",
                sourceThreadId: parentThreadId,
                targetThreadId: threadId,
                sourcePoint: { threadId: parentThreadId, runId: parentRunId },
                basePoint: null,
                sourceProviderInstanceId: newInstanceId,
                targetProviderInstanceId: newInstanceId,
                targetRunId: runId,
                status: "pending",
                resolution: null,
                createdBy: "user",
                error: null,
                createdAt: now,
                updatedAt: now,
                consumedAt: null,
              },
            ],
      contextHandoffs: [
        {
          id: ContextHandoffId.make("side-chat-context"),
          transferId: ContextTransferId.make("side-chat-fork"),
          threadId,
          targetRunId: input.sideChat.contextRun === "current" ? runId : earlierRunId,
          fromProviderThreadIds: [],
          toProviderThreadId: input.sideChat.switchedProvider
            ? oldProviderThreadId
            : providerThreadId,
          coveredRunOrdinals: { from: 1, to: 1 },
          strategy: "manual_context",
          status: "ready",
          summaryMessageId: null,
          summaryText: "SIDE_CHAT_CONTEXT",
          createdByProviderInstanceId: null,
          createdAt: now,
          updatedAt: now,
          ...(input.sideChat.contextRun === "delivered"
            ? {
                delivery: {
                  nativeThreadId: "side-chat-native",
                  status: "inline" as const,
                  itemIds: [],
                },
              }
            : {}),
        },
      ],
    };
  }
  if (input.sideChat?.unsentResume) {
    const originalMessageId = MessageId.make("original-unsent-message");
    projection = {
      ...projection,
      runs: [
        {
          ...run,
          id: RunId.make("stopped-run"),
          manualContinuationOfRunId: undefined,
          userMessageId: originalMessageId,
          status: "interrupted",
          ordinal: 1,
        },
        ...projection.runs,
      ],
      messages: [
        { ...message, id: originalMessageId, text: "Original request" },
        ...projection.messages,
      ],
    };
  }
  if (input.sideChat?.repeatedResume) {
    const retry = RunId.make("stopped-resume");
    projection = {
      ...projection,
      runs: projection.runs
        .map((r) => (r.id === runId ? { ...r, manualContinuationOfRunId: retry } : r))
        .concat({
          ...run,
          id: retry,
          manualContinuationOfRunId: RunId.make("stopped-run"),
          status: "interrupted",
        }),
    };
  }
  if (input.sideChat?.acceptedResume) {
    const acceptedId = RunAttemptId.make("accepted-original");
    projection = {
      ...projection,
      attempts: [
        ...projection.attempts,
        {
          ...projection.attempts[0]!,
          id: acceptedId,
          runId: RunId.make("stopped-run"),
          providerThreadId: oldProviderThreadId,
          status: "interrupted",
        },
        ...(input.sideChat.restartedResume
          ? [
              {
                ...projection.attempts[0]!,
                id: RunAttemptId.make("unaccepted-replacement"),
                runId: RunId.make("stopped-run"),
                attemptOrdinal: 2,
                reason: "steering_restart" as const,
                status: "interrupted" as const,
              },
            ]
          : []),
      ],
      providerTurns: [
        ...projection.providerTurns,
        {
          id: ProviderTurnId.make("accepted-original-turn"),
          runAttemptId: acceptedId,
          providerThreadId: oldProviderThreadId,
          nodeId: rootNodeId,
          ordinal: 1,
          nativeTurnRef: null,
          status: "interrupted",
          startedAt: now,
          completedAt: now,
        },
      ],
    };
  }
  if ("historyReadFailureAfterFallback" in input || "resumeFailure" in input) {
    const nativeThreadRef = {
      driver: providerThread.driver,
      nativeId: "native-resume-thread",
      strength: "strong" as const,
    };
    projection = {
      ...projection,
      providerThreads: projection.providerThreads.map((candidate) =>
        candidate.id === providerThreadId ? { ...candidate, nativeThreadRef } : candidate,
      ),
    };
  }
  const previousTurnId = ProviderTurnId.make("previous-provider-turn");
  if (input.previousTurn !== undefined) {
    const previousRunId = RunId.make("previous-failed-run");
    const previousAttemptId = RunAttemptId.make("previous-failed-attempt");
    const steeredAttemptId = RunAttemptId.make("previous-steered-attempt");
    const previousProviderThreadId = input.previousTurn.differentThread
      ? oldProviderThreadId
      : providerThreadId;
    projection = {
      ...projection,
      attempts: [
        {
          id: previousAttemptId,
          runId: previousRunId,
          attemptOrdinal: 1,
          rootNodeId: NodeId.make("previous-root"),
          providerInstanceId: newInstanceId,
          providerThreadId: previousProviderThreadId,
          providerTurnId: null,
          reason: "initial",
          status: input.previousTurn.supersededTurn === true ? "superseded" : "interrupted",
          startedAt: now,
          completedAt: now,
        },
        ...(input.previousTurn.supersededTurn === true
          ? [
              {
                id: steeredAttemptId,
                runId: previousRunId,
                attemptOrdinal: 2,
                rootNodeId: NodeId.make("previous-steered-root"),
                providerInstanceId: newInstanceId,
                providerThreadId: previousProviderThreadId,
                providerTurnId: null,
                reason: "steering_restart" as const,
                status: "interrupted" as const,
                startedAt: null,
                completedAt: now,
              },
            ]
          : []),
        ...projection.attempts,
      ],
      runs: [
        {
          ...run,
          id: previousRunId,
          ordinal: 1,
          status: input.previousTurn.runStatus,
          rootNodeId:
            input.previousTurn.supersededTurn === true
              ? NodeId.make("previous-steered-root")
              : NodeId.make("previous-root"),
          activeAttemptId:
            input.previousTurn.supersededTurn === true ? steeredAttemptId : previousAttemptId,
          providerThreadId: previousProviderThreadId,
          completedAt: now,
        },
        run,
      ],
      providerThreads: [
        {
          ...providerThread,
          nativeThreadRef: {
            driver: providerThread.driver,
            nativeId: "existing-native-conversation",
            strength: "strong",
          },
        },
      ],
      providerTurns: [
        // The steered attempt reached the provider once; only the earlier attempt's
        // turn is still running when the run was interrupted.
        ...(input.previousTurn.supersededTurn === true
          ? [
              {
                id: ProviderTurnId.make("previous-steered-turn"),
                providerThreadId: previousProviderThreadId,
                nodeId: NodeId.make("previous-steered-root"),
                runAttemptId: steeredAttemptId,
                ordinal: 0,
                nativeTurnRef: null,
                status: "interrupted" as const,
                startedAt: now,
                completedAt: now,
              },
            ]
          : []),
        {
          id: previousTurnId,
          providerThreadId: previousProviderThreadId,
          nodeId: NodeId.make("previous-root"),
          runAttemptId: previousAttemptId,
          ordinal: 1,
          nativeTurnRef: null,
          status: input.previousTurn.turnStatus,
          startedAt: now,
          completedAt: input.previousTurn.turnStatus === "running" ? null : now,
        },
      ],
    };
  }
  let providerBusy =
    (input.previousTurn?.runStatus === "failed" ||
      input.previousTurn?.runStatus === "interrupted") &&
    input.previousTurn.turnStatus === "running" &&
    !input.previousTurn.differentThread &&
    input.previousTurn.liveSession !== false;
  const interruptTurn = vi.fn((request: ProviderAdapter.ProviderAdapterV2InterruptInput) =>
    Effect.gen(function* () {
      expect(request.providerTurnId).toBe(previousTurnId);
      expect(request.providerThread.id).toBe(providerThreadId);
      if (input.previousTurn?.interruptFailure) {
        return yield* new ProviderAdapter.ProviderAdapterInterruptError({
          driver: providerThread.driver,
          providerThreadId,
          providerTurnId: request.providerTurnId,
          cause: "provider interrupt failed",
        });
      }
      providerBusy = false;
      if (input.previousTurn?.interruptCurrentRun) interruptRun();
    }),
  );
  const events: Array<OrchestrationV2DomainEvent> = [];
  const interruptRun = () => {
    projection = {
      ...projection,
      runs: projection.runs.map((candidate) =>
        candidate.id === runId
          ? { ...candidate, status: "interrupted", completedAt: now }
          : candidate,
      ),
    };
  };
  const ensureThread = vi.fn(() =>
    Effect.sync(() => {
      if (input.interruptRunBeforeOpenFailure === true) interruptRun();
    }).pipe(
      Effect.andThen(
        Effect.fail(
          new ProviderAdapter.ProviderAdapterEventStreamError({
            driver: providerThread.driver,
            providerSessionId,
            cause: input.ensureThreadFailure,
          }),
        ),
      ),
    ),
  );
  const fallbackEnsureThread = vi.fn(() => Effect.succeed(providerThread));
  const providerSession = {
    id: providerSessionId,
    driver: providerThread.driver,
    providerInstanceId: newInstanceId,
    status: "ready",
    cwd: "/tmp/native-account-command",
    model: null,
    capabilities: {
      ...CodexProviderCapabilitiesV2,
      threads: {
        ...CodexProviderCapabilitiesV2.threads,
        canForkWhileSourceRunning:
          input.canForkWhileSourceRunning ??
          CodexProviderCapabilitiesV2.threads.canForkWhileSourceRunning,
      },
      turns: {
        ...CodexProviderCapabilitiesV2.turns,
        exposesNativeTurnId:
          input.exposesNativeTurnId ?? CodexProviderCapabilitiesV2.turns.exposesNativeTurnId,
        ...(input.nativeGoals === undefined ? {} : { supportsNativeGoals: input.nativeGoals }),
      },
    },
    createdAt: now,
    updatedAt: now,
    lastError: null,
  };
  const resumeFallbackSession = {
    driver: providerThread.driver,
    providerSession,
    resumeThread: () =>
      Effect.fail(
        input.resumeFailure ??
          new ProviderAdapter.ProviderAdapterEventStreamError({
            driver: providerThread.driver,
            providerSessionId,
            cause: "native thread is gone",
          }),
      ),
    ensureThread: fallbackEnsureThread,
  };
  const startTurn = vi.fn((_turn: ProviderAdapter.ProviderAdapterV2TurnInput) => Effect.void);
  const sideChatThread = {
    ...providerThread,
    nativeThreadRef: {
      driver: providerThread.driver,
      nativeId: "side-chat-native",
      strength: "strong" as const,
    },
  };
  const forkThread = vi.fn<ProviderAdapter.ProviderAdapterV2SessionRuntime["forkThread"]>(() =>
    Effect.succeed(sideChatThread),
  );
  const sideChatSession = {
    driver: providerThread.driver,
    providerSession,
    ensureThread: () => Effect.succeed(sideChatThread),
    resumeThread: () => Effect.succeed(sideChatThread),
    forkThread,
    startTurn,
    resumeTurn: input.nativeResumeUnsupported
      ? undefined
      : (input: ProviderAdapter.ProviderAdapterV2ResumeTurnInput) =>
          startTurn(ProviderAdapter.resumeTurnInput(input)),
  };
  const open = vi.fn(() =>
    input.sideChat !== undefined || input.applicationId !== undefined || input.generalChat === true
      ? Effect.succeed(sideChatSession as never)
      : input.interruptOpen === true
        ? Effect.interrupt
        : "historyReadFailureAfterFallback" in input || "resumeFailure" in input
          ? Effect.succeed(resumeFallbackSession as never)
          : "ensureThreadFailure" in input
            ? Effect.succeed({ driver: providerThread.driver, ensureThread } as never)
            : "openFailure" in input
              ? Effect.sync(() => {
                  if (input.interruptRunBeforeOpenFailure === true) interruptRun();
                }).pipe(
                  Effect.andThen(
                    Effect.fail(
                      new ProviderSessionManager.ProviderSessionOpenError({
                        instanceId: newInstanceId,
                        providerSessionId,
                        cause: input.openFailure,
                      }),
                    ),
                  ),
                )
              : input.failReadsAfterRunning === true || input.previousTurn !== undefined
                ? Effect.succeed({
                    driver: providerThread.driver,
                    providerSession,
                    ensureThread: () => Effect.succeed(providerThread),
                    resumeThread: () => Effect.succeed(projection.providerThreads[0]),
                  } as never)
                : Effect.die("A local command must not open a native session."),
  );
  const startRootRun = vi.fn<
    (
      input: RunExecutionService.RunExecutionServiceV2StartRootRunInput,
    ) => Effect.Effect<void, RunExecutionService.RunExecutionServiceV2Error>
  >((runInput) =>
    input.sideChat !== undefined || input.applicationId !== undefined || input.generalChat === true
      ? (runInput.resume
          ? runInput.session.resumeTurn!({
              ...runInput,
              messageId: runInput.message.messageId,
            } as never)
          : runInput.session.startTurn(runInput as never)
        ).pipe(Effect.orDie)
      : input.failReadsAfterRunning === true || input.previousTurn !== undefined
        ? Effect.suspend(() =>
            providerBusy ? Effect.die("The previous provider turn is still running.") : Effect.void,
          )
        : Effect.die("A local command must not start a native turn."),
  );
  const failReadIfRunning = Effect.suspend(() =>
    input.failReadsAfterRunning === true &&
    projection.runs.find((candidate) => candidate.id === runId)?.status === "running"
      ? Effect.fail(
          new ProjectionStore.ProjectionStoreReadError({ threadId, cause: "database unavailable" }),
        )
      : Effect.void,
  );
  const tryHandlePromptCommand = vi.fn(() =>
    input.logoutFailure === undefined
      ? Effect.succeed(true)
      : Effect.fail(
          new ProviderSetupError({
            instanceId: oldInstanceId,
            operation: "logout",
            detail: input.logoutFailure,
          }),
        ),
  );
  const writeIfRunCurrent = vi.fn<EventSink.EventSinkV2["Service"]["writeIfRunCurrent"]>(
    ({ events: incoming, activeAttemptId, expectedStatus }) =>
      "writeFailure" in input
        ? Effect.fail(
            new EventSink.EventSinkWriteError({
              eventCount: incoming.length,
              cause: input.writeFailure,
            }),
          )
        : Effect.sync(() => {
            const current = projection.runs.find((candidate) => candidate.id === runId);
            const committed =
              current !== undefined &&
              current.activeAttemptId === activeAttemptId &&
              current.status === expectedStatus;
            if (committed) {
              for (const event of incoming) {
                expect(isDomainEvent(event)).toBe(true);
                events.push(event);
                projection = ProjectionStore.applyToProjection(projection, event);
              }
            }
            return { committed, storedEvents: [] };
          }),
  );
  const resolveRuntimePolicy = vi.fn(
    ({ thread }: Parameters<RuntimePolicy.RuntimePolicyV2Shape["resolve"]>[0]) =>
      Effect.succeed({
        cwd: "/tmp/native-account-command",
        runtimeMode: thread.runtimeMode,
      } as never),
  );
  const getThreadRecords = vi.fn<ProjectionStore.ProjectionStoreV2Shape["getThreadRecords"]>((id) =>
    Effect.succeed(id === parentThreadId ? parentRecords : projection),
  );
  const prepareProviderHandoff = vi.fn<
    ContextHandoffService.ContextHandoffServiceV2["Service"]["prepareProviderHandoff"]
  >((handoff) =>
    input.sideChat?.nativeForkFrom === undefined
      ? Effect.die("history read must fail first")
      : Effect.succeed({
          ...handoff,
          id: ContextHandoffId.make("side-chat-fork-context"),
          createdByProviderInstanceId: handoff.toProviderInstanceId,
          status: "ready",
          summaryMessageId: null,
          summaryText: "PARENT_HISTORY",
          updatedAt: handoff.createdAt,
        }),
  );
  const getTurnStartContext = vi.fn(() =>
    Effect.succeed({
      ...projection,
      hasConversation: projection.messages.some(
        (m) =>
          m.role === "user" &&
          (m.text.trim().toLowerCase() !== "/compact" || m.attachments.length > 0),
      ),
    }),
  );
  const getRuntimeRecoveryProjection = vi.fn<
    ProjectionStore.ProjectionStoreV2Shape["getRuntimeRecoveryProjection"]
  >(() =>
    input.recoveryReadFailure !== undefined
      ? Effect.fail(
          new ProjectionStore.ProjectionStoreReadError({
            threadId,
            cause: input.recoveryReadFailure,
          }),
        )
      : Effect.as(failReadIfRunning, {
          ...projection,
          hasConversation: projection.messages.some(
            (m) =>
              m.role === "user" &&
              (m.text.trim().toLowerCase() !== "/compact" || m.attachments.length > 0),
          ),
        }),
  );
  const getRun = vi.fn<ProjectionStore.ProjectionStoreV2Shape["getRun"]>((_threadId, id) =>
    Effect.as(
      failReadIfRunning,
      projection.runs.find((candidate) => candidate.id === id),
    ),
  );
  const layer = ProviderTurnStart.layer.pipe(
    Layer.provide(
      Layer.mergeAll(
        Layer.mock(ContextHandoffService.ContextHandoffServiceV2)({
          prepareProviderHandoff,
        }),
        Layer.mock(EventSink.EventSinkV2)({
          writeIfRunCurrent,
          write: ({ events: incoming }) =>
            Effect.sync(() => {
              for (const event of incoming) {
                events.push(event);
                projection = ProjectionStore.applyToProjection(projection, event);
              }
              return [];
            }),
        }),
        IdAllocator.layer,
        Layer.mock(TurnItemPositionStore.TurnItemPositionStoreV2)({}),
        ServerSettings.layerTest(),
        Layer.mock(ProjectionStore.ProjectionStoreV2)({
          getThreadRecords,
          getTurnStartContext,
          getRuntimeRecoveryProjection,
          getRun,
          getTurnStartHistory: () =>
            input.sideChat !== undefined ||
            input.applicationId !== undefined ||
            input.generalChat === true ||
            input.previousTurn !== undefined
              ? Effect.succeed([])
              : Effect.fail(
                  new ProjectionStore.ProjectionStoreReadError({
                    threadId,
                    cause: input.historyReadFailureAfterFallback,
                  }),
                ),
        }),
        Layer.mock(ProviderSessionManager.ProviderSessionManagerV2)({
          open,
          get: () =>
            Effect.succeed(
              input.previousTurn?.liveSession === false
                ? Option.none()
                : Option.some({
                    driver: providerThread.driver,
                    providerSessionId,
                    interruptTurn,
                  } as unknown as ProviderAdapter.ProviderAdapterV2SessionRuntime),
            ),
        }),
        Layer.mock(ProviderAuthService.ProviderAuthService)({ tryHandlePromptCommand }),
        Layer.mock(RunExecutionService.RunExecutionServiceV2)({
          startRootRun,
        }),
        Layer.succeed(ProviderUsageAnalytics.ProviderTurnAnalytics, {
          runStarted: () => Effect.void,
          turnCompleted: () => Effect.void,
          runSettled: (report) => Effect.sync(() => void settledRuns.push(report.status)),
        }),
        Layer.mock(RuntimePolicy.RuntimePolicyV2)({
          resolve: resolveRuntimePolicy,
        }),
      ),
    ),
  );
  return {
    layer,
    interruptRun,
    settledRuns,
    getThreadRecords,
    getTurnStartContext,
    getRuntimeRecoveryProjection,
    getRun,
    setProjection: (next: OrchestrationV2ThreadProjection) => {
      projection = next;
    },
    resolveRuntimePolicy,
    open,
    fallbackEnsureThread,
    writeIfRunCurrent,
    startRootRun,
    startTurn,
    forkThread,
    prepareProviderHandoff,
    interruptTurn,
    tryHandlePromptCommand,
    events,
    oldInstanceId,
    newInstanceId,
    attemptId,
    projection: () => projection,
    start: Effect.gen(function* () {
      yield* (yield* ProviderTurnStart.ProviderTurnStartServiceV2).start({ threadId, runId });
    }).pipe(Effect.provide(layer)),
    startWithRetry: Effect.gen(function* () {
      yield* (yield* ProviderTurnStart.ProviderTurnStartServiceV2).start({
        threadId,
        runId,
        willRetry: true,
      });
    }).pipe(Effect.provide(layer)),
  };
}

function layerStartEffectWorker(
  harness: ReturnType<typeof makeLocalCommandHarness>,
  control: Partial<ProviderTurnControlService.ProviderTurnControlServiceV2["Service"]> = {},
) {
  const executor = EffectWorker.layerExecutor.pipe(
    Layer.provide(
      Layer.mergeAll(
        harness.layer,
        Layer.mock(ProviderSessionManager.ProviderSessionManagerV2)({}),
        Layer.mock(ProviderTurnControlService.ProviderTurnControlServiceV2)(control),
        Layer.mock(RunFinalizationService.RunFinalizationService)({}),
        Layer.mock(CheckpointRollbackService.CheckpointRollbackServiceV2)({}),
        Layer.mock(RuntimeRequestService.RuntimeRequestServiceV2)({}),
        Layer.mock(ThreadTitleRegenerationService.ThreadTitleRegenerationService)({}),
        Layer.mock(ThreadManagementService.ThreadManagementService)({}),
        Layer.mock(ProjectionStore.ProjectionStoreV2)({}),
        ServerSettings.layerTest(),
      ),
    ),
  );
  return EffectWorker.layerWithOptions({ maxAttempts: 2 }).pipe(
    Layer.provideMerge(
      Layer.merge(executor, EffectOutbox.layer.pipe(Layer.provide(SqlitePersistence.layerMemory))),
    ),
  );
}

const enqueueStart = (
  projection: OrchestrationV2ThreadProjection,
  request?: EffectOutbox.OrchestrationEffectRequestV2,
) =>
  Effect.gen(function* () {
    const outbox = yield* EffectOutbox.EffectOutboxV2;
    const run = projection.runs.at(-1)!;
    yield* outbox.enqueue([
      {
        id: "effect:failed-start",
        commandId: CommandId.make("command:failed-start"),
        threadId: run.threadId,
        request: request ?? { type: "provider-turn.start", runId: run.id },
      },
    ]);
    return { storedEffect: outbox.get("effect:failed-start").pipe(Effect.map(Option.getOrThrow)) };
  });

effectIt.effect(
  "settles an exhausted start effect without claiming an external turn stopped",
  () => {
    const harness = makeLocalCommandHarness({ text: "Continue", missingProviderSession: true });
    const projection = harness.projection();
    const previousAttempt = {
      ...projection.attempts[0]!,
      id: RunAttemptId.make("superseded-attempt"),
      rootNodeId: NodeId.make("superseded-root"),
      status: "superseded" as const,
    };
    const externalTurn = {
      id: ProviderTurnId.make("still-running-provider-turn"),
      providerThreadId: projection.providerThreads[0]!.id,
      nodeId: previousAttempt.rootNodeId,
      runAttemptId: previousAttempt.id,
      nativeTurnRef: null,
      ordinal: 1,
      status: "running" as const,
      startedAt: projection.updatedAt,
      completedAt: null,
    };
    harness.setProjection({
      ...projection,
      attempts: [
        previousAttempt,
        { ...projection.attempts[0]!, attemptOrdinal: 2, reason: "steering_restart" },
      ],
      providerTurns: [externalTurn],
    });

    return Effect.gen(function* () {
      const worker = yield* EffectWorker.OrchestrationEffectWorkerV2;
      const { storedEffect } = yield* enqueueStart(harness.projection());
      expect(yield* worker.drain()).toBe(1);
      expect(yield* storedEffect).toMatchObject({ status: "pending", attemptCount: 1 });
      expect(harness.projection().runs.at(-1)?.status).toBe("starting");
      expect(harness.events).toEqual([]);

      yield* TestClock.adjust("100 millis");
      expect(yield* worker.drain()).toBe(1);
      expect(yield* storedEffect).toMatchObject({ status: "succeeded", attemptCount: 2 });
      expect(harness.projection().runs.at(-1)).toMatchObject({ status: "failed", startedAt: null });
      expect(harness.projection().attempts.at(-1)).toMatchObject({
        status: "failed",
        startedAt: null,
      });
      expect(harness.projection().nodes[0]).toMatchObject({ status: "failed", startedAt: null });
      expect(harness.projection().turnItems).toMatchObject([
        {
          type: "error",
          status: "failed",
          title: "Turn failed to start",
          failure: {
            class: "unknown",
            message:
              "T3 Code could not start this turn. Send the message again; if it keeps failing, check the server logs.",
          },
        },
      ]);
      expect(harness.open).not.toHaveBeenCalled();
      expect(harness.startRootRun).not.toHaveBeenCalled();
      expect(harness.projection().providerTurns).toEqual([externalTurn]);
    }).pipe(Effect.provide(layerStartEffectWorker(harness)));
  },
);

effectIt.effect("retries a failed settlement past the start budget until it is persisted", () => {
  const harness = makeLocalCommandHarness({ text: "Continue", missingProviderSession: true });
  harness.writeIfRunCurrent.mockImplementationOnce(({ events }) =>
    Effect.fail(
      new EventSink.EventSinkWriteError({
        eventCount: events.length,
        cause: "storage unavailable",
      }),
    ),
  );

  return Effect.gen(function* () {
    const worker = yield* EffectWorker.OrchestrationEffectWorkerV2;
    const { storedEffect } = yield* enqueueStart(harness.projection());
    yield* worker.drain();
    yield* TestClock.adjust("100 millis");
    expect(yield* worker.drain()).toBe(1);
    expect(yield* storedEffect).toMatchObject({ status: "pending", attemptCount: 2 });
    expect(harness.projection().runs.at(-1)?.status).toBe("starting");
    expect(harness.events).toEqual([]);

    yield* TestClock.adjust("200 millis");
    expect(yield* worker.drain()).toBe(1);
    expect(yield* storedEffect).toMatchObject({ status: "succeeded", attemptCount: 3 });
    expect(harness.projection().runs.at(-1)?.status).toBe("failed");
    expect(harness.projection().turnItems).toHaveLength(1);
  }).pipe(Effect.provide(layerStartEffectWorker(harness)));
});

effectIt.effect.each(["interrupt", "start"] as const)(
  "keeps a failed restart %s separate from starting-run settlement",
  (stage) => {
    const harness = makeLocalCommandHarness({ text: "Continue", missingProviderSession: true });
    const projection = harness.projection();
    const run = projection.runs.at(-1)!;
    const providerTurnId = ProviderTurnId.make("restart-interrupted-turn");
    return Effect.gen(function* () {
      const worker = yield* EffectWorker.OrchestrationEffectWorkerV2;
      const { storedEffect } = yield* enqueueStart(projection, {
        type: "provider-turn.restart",
        runId: run.id,
        providerSessionId: ProviderSessionId.make("restart-interrupted-session"),
        providerThreadId: projection.providerThreads[0]!.id,
        providerTurnId,
        interruptedAttemptId: RunAttemptId.make("restart-interrupted-attempt"),
      });
      yield* worker.drain();
      yield* TestClock.adjust("100 millis");
      expect(yield* worker.drain()).toBe(1);
      if (stage === "interrupt") {
        yield* TestClock.adjust("200 millis");
        expect(yield* worker.drain()).toBe(1);
        expect(yield* storedEffect).toMatchObject({ status: "pending", attemptCount: 3 });
        expect(harness.projection().runs.at(-1)?.status).toBe("starting");
        expect(harness.events).toEqual([]);
        expect(harness.writeIfRunCurrent).not.toHaveBeenCalled();
      } else {
        expect(yield* storedEffect).toMatchObject({ status: "succeeded", attemptCount: 2 });
        expect(harness.projection().runs.at(-1)?.status).toBe("failed");
        expect(harness.projection().turnItems).toMatchObject([
          { type: "error", title: "Turn failed to start" },
        ]);
      }
    }).pipe(
      Effect.provide(
        layerStartEffectWorker(harness, {
          interruptAndAwaitTerminal: () =>
            stage === "interrupt"
              ? Effect.fail(
                  new ProviderTurnControlService.ProviderTurnControlError({
                    threadId: run.threadId,
                    operation: "restart",
                    providerTurnId,
                    cause: "provider interrupt failed",
                  }),
                )
              : Effect.void,
        }),
      ),
    );
  },
);

effectIt.effect.each(["Stop", "a replacement attempt"] as const)(
  "does not overwrite %s committed during the final start failure write",
  (change) => {
    const harness = makeLocalCommandHarness({ text: "Continue", missingProviderSession: true });
    const write = harness.writeIfRunCurrent.getMockImplementation()!;
    let protectedProjection = harness.projection();
    harness.writeIfRunCurrent.mockImplementationOnce((input) =>
      Effect.suspend(() => {
        const projection = harness.projection();
        if (change === "Stop") harness.interruptRun();
        else {
          harness.setProjection({
            ...projection,
            runs: projection.runs.map((run) => ({
              ...run,
              activeAttemptId: RunAttemptId.make("replacement-attempt"),
              rootNodeId: NodeId.make("replacement-root"),
            })),
          });
        }
        protectedProjection = harness.projection();
        return write(input);
      }),
    );

    return Effect.gen(function* () {
      const worker = yield* EffectWorker.OrchestrationEffectWorkerV2;
      const { storedEffect } = yield* enqueueStart(harness.projection());
      yield* worker.drain();
      yield* TestClock.adjust("100 millis");
      expect(yield* worker.drain()).toBe(1);
      expect(harness.writeIfRunCurrent).toHaveBeenCalledOnce();
      expect(harness.projection()).toEqual(protectedProjection);
      expect(harness.events).toEqual([]);
      expect(yield* storedEffect).toMatchObject({ status: "succeeded" });
    }).pipe(Effect.provide(layerStartEffectWorker(harness)));
  },
);

effectIt.effect("preserves a replacement committed after the final pre-running start read", () => {
  const harness = makeLocalCommandHarness({ text: "Continue", missingProviderSession: true });
  const read = harness.getTurnStartContext.getMockImplementation()!;
  let reads = 0;
  let replacement: OrchestrationV2ThreadProjection;
  harness.getTurnStartContext.mockImplementation(() =>
    Effect.suspend(() => {
      const snapshot = read();
      reads++;
      if (reads === 2) {
        const projection = harness.projection();
        const attemptId = RunAttemptId.make("replacement-before-fallback");
        const rootNodeId = NodeId.make("replacement-root-before-fallback");
        replacement = {
          ...projection,
          runs: projection.runs.map((run) => ({ ...run, activeAttemptId: attemptId, rootNodeId })),
          attempts: [
            ...projection.attempts,
            { ...projection.attempts[0]!, id: attemptId, rootNodeId },
          ],
          nodes: [...projection.nodes, { ...projection.nodes[0]!, id: rootNodeId }],
        };
        harness.setProjection(replacement);
      }
      return snapshot;
    }),
  );
  return Effect.gen(function* () {
    const worker = yield* EffectWorker.OrchestrationEffectWorkerV2;
    const { storedEffect } = yield* enqueueStart(harness.projection());
    yield* worker.drain();
    yield* TestClock.adjust("100 millis");
    expect(yield* worker.drain()).toBe(1);
    expect(harness.projection()).toEqual(replacement!);
    expect(harness.events).toEqual([]);
    expect(yield* storedEffect).toMatchObject({ status: "succeeded", attemptCount: 2 });
  }).pipe(Effect.provide(layerStartEffectWorker(harness)));
});

effectIt.effect("preserves a replacement committed before exhausted start settlement reads", () =>
  Effect.gen(function* () {
    const harness = makeLocalCommandHarness({ text: "Continue", failReadsAfterRunning: true });
    harness.getRuntimeRecoveryProjection.mockImplementation(() =>
      Effect.succeed(harness.projection()),
    );
    harness.getRun.mockImplementation((_threadId, id) =>
      Effect.succeed(harness.projection().runs.find((candidate) => candidate.id === id)),
    );
    const projection = harness.projection();
    const run = projection.runs[0]!;
    const replacementAttemptId = RunAttemptId.make("replacement-before-settlement");
    const replacementRootId = NodeId.make("replacement-root-before-settlement");
    const providerTurn = {
      id: ProviderTurnId.make("old-start-provider-turn"),
      providerThreadId: run.providerThreadId!,
      nodeId: run.rootNodeId!,
      runAttemptId: run.activeAttemptId!,
      nativeTurnRef: null,
      ordinal: 1,
      status: "running" as const,
      startedAt: projection.updatedAt,
      completedAt: null,
    };
    const turnIngested = yield* Deferred.make<void>();
    const storageFailure = new EventSink.EventSinkWriteError({
      eventCount: 5,
      cause: "terminal-write ownership query unavailable",
    });
    const write = harness.writeIfRunCurrent.getMockImplementation()!;
    harness.writeIfRunCurrent.mockImplementation((input) =>
      input.expectedStatus === "running" ? Effect.fail(storageFailure) : write(input),
    );
    harness.open.mockImplementationOnce(() =>
      Effect.fail(
        new ProviderSessionManager.ProviderSessionOpenError({
          instanceId: harness.newInstanceId,
          providerSessionId: projection.providerThreads[0]!.providerSessionId!,
          cause: "transient session failure",
        }),
      ),
    );
    const executionLayer = RunExecutionService.layer.pipe(
      Layer.provide(
        Layer.mergeAll(
          McpAppModelContext.layerEmpty,
          PreviewAgentActivity.layer,
          Layer.mock(TurnItemPositionStore.TurnItemPositionStoreV2)({}),
          Layer.mock(EventSink.EventSinkV2)({
            consumeProviderEvents: (source, process, after) =>
              source.pipe(
                Stream.mapEffect((event) => process(event).pipe(Effect.andThen(after))),
                Stream.takeUntil(Boolean),
                Stream.runDrain,
              ),
            writeIfRunCurrent: harness.writeIfRunCurrent,
          }),
          IdAllocator.layer,
          ThreadCommandExecutor.layer,
          Layer.mock(ProviderEventIngestor.ProviderEventIngestorV2)({
            ingestNormalized: () =>
              Effect.sync(() => {
                harness.setProjection({ ...harness.projection(), providerTurns: [providerTurn] });
              }).pipe(Effect.andThen(Deferred.succeed(turnIngested, undefined)), Effect.as([])),
          }),
          ServerSettings.layerTest(),
        ),
      ),
    );
    let protectedProjection = projection;
    let escapedStartError: RunExecutionService.RunExecutionServiceV2Error | undefined;
    return yield* Effect.gen(function* () {
      const worker = yield* EffectWorker.OrchestrationEffectWorkerV2;
      const outbox = yield* EffectOutbox.EffectOutboxV2;
      harness.startRootRun.mockImplementation((input) =>
        Effect.gen(function* () {
          const execution = yield* RunExecutionService.RunExecutionServiceV2;
          yield* execution.startRootRun({
            ...input,
            session: {
              ...input.session,
              events: Stream.concat(
                Stream.succeed({
                  type: "provider_turn.updated" as const,
                  driver: input.providerThread.driver,
                  threadId: run.threadId,
                  providerTurn,
                }),
                Stream.never,
              ),
              startTurn: () =>
                Effect.gen(function* () {
                  yield* Deferred.await(turnIngested);
                  const current = harness.projection();
                  expect(current.runs[0]?.status).toBe("running");
                  // Steering commits a new attempt while the original start still owns the lane.
                  harness.setProjection({
                    ...current,
                    runs: [
                      {
                        ...current.runs[0]!,
                        status: "starting",
                        activeAttemptId: replacementAttemptId,
                        rootNodeId: replacementRootId,
                      },
                    ],
                    attempts: [
                      {
                        ...current.attempts[0]!,
                        status: "superseded",
                        completedAt: current.updatedAt,
                      },
                      {
                        ...projection.attempts[0]!,
                        id: replacementAttemptId,
                        rootNodeId: replacementRootId,
                        attemptOrdinal: 2,
                        reason: "steering_restart",
                      },
                    ],
                    nodes: [
                      {
                        ...current.nodes[0]!,
                        status: "interrupted",
                        completedAt: current.updatedAt,
                      },
                      {
                        ...projection.nodes[0]!,
                        id: replacementRootId,
                        rootNodeId: replacementRootId,
                      },
                    ],
                  });
                  protectedProjection = harness.projection();
                  yield* outbox
                    .enqueue([
                      {
                        id: "effect:replacement-restart",
                        commandId: CommandId.make("command:replacement-restart"),
                        threadId: run.threadId,
                        request: {
                          type: "provider-turn.restart",
                          runId: run.id,
                          providerSessionId: input.providerSessionId,
                          providerThreadId: run.providerThreadId!,
                          providerTurnId: providerTurn.id,
                          interruptedAttemptId: input.attemptId,
                        },
                      },
                    ])
                    .pipe(Effect.orDie);
                  return yield* new ProviderAdapter.ProviderAdapterTurnStartError({
                    driver: input.session.driver,
                    threadId: run.threadId,
                    providerThreadId: run.providerThreadId!,
                    runId: run.id,
                    cause: "provider start failed after publishing its turn",
                  });
                }),
            },
          });
        }).pipe(
          Effect.tapError((error) =>
            Effect.sync(() => {
              escapedStartError = error;
            }),
          ),
          Effect.provide(executionLayer.pipe(Layer.orDie)),
        ),
      );
      const { storedEffect } = yield* enqueueStart(projection);
      expect(yield* worker.drain()).toBe(1);
      yield* TestClock.adjust("100 millis");
      expect(yield* worker.drain(1)).toBe(1);
      expect(escapedStartError).toMatchObject({ cause: { write: storageFailure } });
      expect(yield* outbox.get("effect:replacement-restart")).toMatchObject({
        value: { status: "pending", attemptCount: 0 },
      });
      expect(yield* storedEffect).toMatchObject({ status: "succeeded", attemptCount: 2 });
      expect(harness.projection()).toEqual(protectedProjection);
    }).pipe(Effect.provide(layerStartEffectWorker(harness)));
  }),
);

effectIt.effect("recovers an abandoned failed turn before continuing its native conversation", () =>
  Effect.gen(function* () {
    const harness = makeLocalCommandHarness({
      text: "Continue",
      previousTurn: { runStatus: "failed", turnStatus: "running" },
    });

    yield* harness.start;

    expect(harness.interruptTurn).toHaveBeenCalledOnce();
    expect(harness.projection().runs.at(-1)?.status).toBe("running");
    expect(harness.projection().providerTurns[0]).toMatchObject({
      status: "interrupted",
      completedAt: expect.anything(),
    });
    expect(harness.startRootRun).toHaveBeenCalledOnce();
    expect(harness.startRootRun.mock.calls[0]?.[0].providerThread.nativeThreadRef?.nativeId).toBe(
      "existing-native-conversation",
    );
  }),
);

effectIt.effect(
  "recovers a running turn its interrupted run left behind on a superseded attempt",
  () =>
    Effect.gen(function* () {
      const harness = makeLocalCommandHarness({
        text: "Continue",
        previousTurn: { runStatus: "interrupted", turnStatus: "running", supersededTurn: true },
      });

      yield* harness.start;

      expect(harness.interruptTurn).toHaveBeenCalledOnce();
      // The steered attempt's turn was already interrupted in the fixture; the
      // repair this asserts is the running turn left on the superseded attempt.
      const abandoned = harness
        .projection()
        .providerTurns.find((turn) => turn.id === ProviderTurnId.make("previous-provider-turn"));
      expect(abandoned).toMatchObject({
        status: "interrupted",
        completedAt: expect.anything(),
      });
      expect(harness.projection().runs.at(-1)?.status).toBe("running");
      expect(harness.startRootRun).toHaveBeenCalledOnce();
    }),
);

it("finds abandoned turns in a long history reading each record a bounded number of times", () => {
  let reads = 0;
  const counted = <T extends object>(record: T): T =>
    new Proxy(record, {
      get: (target, key, receiver) => {
        reads += 1;
        return Reflect.get(target, key, receiver);
      },
    });
  const providerThreadId = ProviderThreadId.make("provider-thread-long-history");
  const endings = ["failed", "interrupted", "cancelled"] as const;
  const runs = [];
  const attempts = [];
  const providerTurns = [];
  for (let index = 0; index < 2_000; index += 1) {
    // Every tenth run ended without completing, after a steering restart.
    const status = index % 10 === 0 ? endings[(index / 10) % endings.length]! : "completed";
    const attemptIds = status === "completed" ? [`a${index}`] : [`a${index}-steered`, `a${index}`];
    runs.push({
      id: `r${index}`,
      ordinal: index + 1,
      status,
      providerThreadId,
      activeAttemptId: attemptIds.at(-1),
    });
    for (const attemptId of attemptIds) {
      attempts.push({ id: attemptId, runId: `r${index}` });
      const running = attemptId === "a10-steered" || attemptId === "a20" || attemptId === "a21";
      providerTurns.push({
        id: `t-${attemptId}`,
        providerThreadId,
        runAttemptId: attemptId,
        status: running ? "running" : "completed",
      });
    }
  }
  const projection = {
    runs: runs.map(counted),
    attempts: attempts.map(counted),
    providerTurns: providerTurns.map(counted),
  } as unknown as Parameters<typeof ProviderTurnStart.abandonedProviderTurns>[0];

  const abandoned = ProviderTurnStart.abandonedProviderTurns(
    projection,
    { ordinal: 2_001 },
    providerThreadId,
  );

  expect(abandoned.map(({ turn, run }) => [turn.id, run.id])).toEqual([
    ["t-a10-steered", "r10"],
    ["t-a20", "r20"],
  ]);
  const records = runs.length + attempts.length + providerTurns.length;
  expect(reads).toBeLessThanOrEqual(4 * records);
});

effectIt.effect("sends new steering text when restarting a manual continuation", () =>
  Effect.gen(function* () {
    const harness = makeLocalCommandHarness({
      text: "New steering instruction",
      manualContinuation: true,
      steeringRestart: true,
      nativeResumeUnsupported: true,
      sideChat: { contextRun: "delivered" },
    });
    yield* harness.start;
    expect(harness.startTurn.mock.calls[0]?.[0].message.text).toBe("New steering instruction");
    expect(harness.startRootRun.mock.calls[0]?.[0].resume).toBe(false);
  }),
);

effectIt.effect("refuses unsupported resume instead of manufacturing a user prompt", () =>
  Effect.gen(function* () {
    const harness = makeLocalCommandHarness({
      text: "",
      manualContinuation: true,
      nativeResumeUnsupported: true,
      sideChat: { contextRun: "delivered" },
    });
    yield* harness.start;
    expect(harness.startTurn).not.toHaveBeenCalled();
    expect(harness.startRootRun).not.toHaveBeenCalled();
    expect(harness.settledRuns).toEqual(["failed"]);
    expect(harness.projection().turnItems).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          type: "error",
          failure: expect.objectContaining({
            message:
              "This provider cannot resume without a new message. Send a message to continue.",
          }),
        }),
      ]),
    );
  }),
);

effectIt.effect.each([
  { contextRun: "current" },
  { contextRun: "failed", switchedProvider: true },
] as const)(
  "a resume that carries pending context asks a provider without native resume to continue: %j",
  (sideChat) =>
    Effect.gen(function* () {
      const harness = makeLocalCommandHarness({
        text: "",
        manualContinuation: true,
        nativeResumeUnsupported: true,
        sideChat,
      });
      yield* harness.start;
      expect(harness.settledRuns).toEqual([]);
      expect(harness.startTurn.mock.calls.map(([turn]) => turn.message.text)).toEqual([
        withInlineContext("SIDE_CHAT_CONTEXT", "Continue where you left off."),
      ]);
    }),
);

effectIt.effect.each([
  { contextRun: "current", runtimeMode: "full-access", context: "SIDE_CHAT_CONTEXT" },
  { contextRun: "failed", runtimeMode: "full-access", context: "SIDE_CHAT_CONTEXT" },
  { contextRun: "cancelled", runtimeMode: "full-access", context: "SIDE_CHAT_CONTEXT" },
  {
    contextRun: "failed",
    switchedProvider: true,
    runtimeMode: "full-access",
    context: "SIDE_CHAT_CONTEXT",
  },
  { contextRun: "delivered", runtimeMode: "full-access", context: "" },
  { contextRun: "delivered", runtimeMode: "full-access", context: "", unsentResume: true },
  {
    contextRun: "delivered",
    runtimeMode: "full-access",
    context: "",
    unsentResume: true,
    repeatedResume: true,
  },
  {
    contextRun: "delivered",
    runtimeMode: "full-access",
    context: "",
    unsentResume: true,
    acceptedResume: true,
  },
  {
    contextRun: "delivered",
    runtimeMode: "full-access",
    context: "",
    unsentResume: true,
    acceptedResume: true,
    restartedResume: true,
  },
  {
    contextRun: "current",
    threadRuntimeMode: "approval-required",
    runtimeMode: "approval-required",
    context: "SIDE_CHAT_CONTEXT",
  },
] as const)(
  "sends side chat context inline once, for the first turn that reaches the provider: %j",
  ({ runtimeMode, context, ...sideChat }) =>
    Effect.gen(function* () {
      const harness = makeLocalCommandHarness({
        text: "",
        manualContinuation: true,
        sideChat,
      });

      yield* harness.start;

      expect(harness.open).toHaveBeenCalledWith(
        expect.objectContaining({ runtimePolicy: expect.objectContaining({ runtimeMode }) }),
      );
      const resendsOriginal =
        "unsentResume" in sideChat &&
        (!("acceptedResume" in sideChat) || "restartedResume" in sideChat);
      const texts = harness.startTurn.mock.calls.map(([turn]) => turn.message.text);
      expect(texts).toHaveLength(1);
      if (resendsOriginal || context === "") {
        expect(texts[0]).toBe(
          withInlineContext(context, resendsOriginal ? "Original request" : ""),
        );
      } else {
        // A resume that has to carry context still tells the agent to continue.
        const contextPrefix = withInlineContext(context, "");
        expect(texts[0]?.startsWith(contextPrefix)).toBe(true);
        expect(texts[0]?.slice(contextPrefix.length).trim()).not.toBe("");
      }
      expect(harness.startTurn.mock.calls[0]?.[0].resume === true).toBe(
        context === "" && !resendsOriginal,
      );
      expect(harness.projection().contextHandoffs).toMatchObject([
        {
          id: "side-chat-context",
          toProviderThreadId: "new-provider-thread",
          delivery: { nativeThreadId: "side-chat-native", status: "inline" },
        },
      ]);
    }),
);

effectIt.effect.each([
  { scheduled: false, status: "superseded" },
  { scheduled: true, status: "ready" },
] as const)(
  "a fresh run starts without failed runs' side chat notes; an unscheduled one retires them: %j",
  ({ scheduled, status }) =>
    Effect.gen(function* () {
      const harness = makeLocalCommandHarness({
        text: "Start over",
        sideChat: { contextRun: "failed" },
      });
      const projection = harness.projection();
      const current = projection.runs.at(-1)!;
      const [note] = projection.contextHandoffs;
      harness.setProjection({
        ...projection,
        runs: projection.runs.map((run) =>
          run.id === current.id ? { ...run, freshContext: true } : run,
        ),
        // Each send that fails before the side chat's fork resolves leaves its own note.
        contextHandoffs: [
          ...projection.contextHandoffs,
          { ...note!, id: ContextHandoffId.make("side-chat-context-retry") },
        ],
        turnItems: scheduled
          ? [
              ...projection.turnItems,
              {
                type: "user_message",
                id: TurnItemId.make("scheduled-fresh-message"),
                threadId: projection.thread.id,
                runId: current.id,
                nodeId: null,
                providerThreadId: current.providerThreadId,
                providerTurnId: null,
                nativeItemRef: null,
                parentItemId: null,
                ordinal: 0,
                status: "completed",
                title: null,
                startedAt: projection.updatedAt,
                completedAt: projection.updatedAt,
                updatedAt: projection.updatedAt,
                createdBy: "user",
                creationSource: "server",
                messageId: current.userMessageId,
                text: "Start over",
                inputIntent: "turn_start",
                attachments: [],
                scheduledTaskId: ScheduledTaskId.make("fresh-session-task"),
              },
            ]
          : projection.turnItems,
      });

      yield* harness.start;

      expect(harness.startTurn.mock.calls[0]?.[0].message.text).toBe("Start over");
      expect(
        harness.projection().contextHandoffs.map((handoff) => [handoff.status, handoff.delivery]),
      ).toEqual([
        [status, undefined],
        [status, undefined],
      ]);
    }),
);

effectIt.effect.each([
  {
    nativeForkFrom: "idle",
    canForkWhileSourceRunning: false,
    sourceBoundary: "native",
    forks: true,
    transferStatus: "consumed",
    handoffIds: [],
  },
  {
    nativeForkFrom: "busy",
    canForkWhileSourceRunning: true,
    sourceBoundary: "native",
    forks: true,
    transferStatus: "consumed",
    handoffIds: [],
  },
  {
    nativeForkFrom: "busy",
    canForkWhileSourceRunning: false,
    sourceBoundary: "native",
    forks: false,
    transferStatus: "resolved_portable",
    handoffIds: ["side-chat-fork-context"],
  },
  {
    nativeForkFrom: "busy",
    canForkWhileSourceRunning: true,
    sourceBoundary: "synthetic",
    forks: false,
    transferStatus: "resolved_portable",
    handoffIds: ["side-chat-fork-context"],
  },
  {
    nativeForkFrom: "busy",
    canForkWhileSourceRunning: true,
    exposesNativeTurnId: false,
    sourceBoundary: "synthetic",
    forks: true,
    transferStatus: "consumed",
    handoffIds: [],
  },
] as const)(
  "runs a planned native side chat fork when the parent is $nativeForkFrom with canForkWhileSourceRunning=$canForkWhileSourceRunning, sourceBoundary=$sourceBoundary and exposesNativeTurnId=$exposesNativeTurnId",
  ({ nativeForkFrom, sourceBoundary, forks, transferStatus, handoffIds, ...capability }) =>
    Effect.gen(function* () {
      const harness = makeLocalCommandHarness({
        text: "What is the main thread doing?",
        sideChat: { contextRun: "current", nativeForkFrom, sourceBoundary },
        ...capability,
      });

      yield* harness.start;

      expect(harness.forkThread).toHaveBeenCalledTimes(forks ? 1 : 0);
      // The parent's rolled-back turn is gone from its native conversation.
      expect(
        harness.forkThread.mock.calls[0]?.[0].sourceProviderTurns?.map((turn) => turn.id),
      ).toEqual(forks ? ["side-chat-parent-turn-1"] : undefined);
      if (forks) {
        expect(harness.forkThread).toHaveBeenCalledWith(
          expect.objectContaining({ providerTurnId: "side-chat-parent-turn-1" }),
        );
      }
      expect(harness.projection().contextTransfers).toMatchObject([
        { id: "side-chat-fork", status: transferStatus },
      ]);
      expect(harness.startTurn.mock.calls[0]?.[0].message.text.includes("PARENT_HISTORY")).toBe(
        !forks,
      );
      expect(harness.projection().providerThreads[0]?.handoffIds).toEqual(handoffIds);
    }),
);

effectIt.effect.each(
  (
    [
      { goalDriver: "opencode", nativeGoals: false },
      { goalDriver: "opencode", nativeGoals: true },
      { goalDriver: "antigravity", nativeGoals: false },
      { goalDriver: "antigravity", nativeGoals: true },
    ] as const
  ).flatMap((choice) => [
    { ...choice, resuming: false },
    { ...choice, resuming: true },
  ]),
)(
  "$goalDriver goal prompts go verbatim whether or not goals are native: $nativeGoals, resuming: $resuming",
  ({ goalDriver, nativeGoals, resuming }) =>
    Effect.gen(function* () {
      const harness = makeLocalCommandHarness({
        text: resuming ? "" : "/goal all tests pass",
        manualContinuation: resuming,
        goalDriver,
        nativeGoals,
        sideChat: { contextRun: "failed", switchedProvider: true, unsentResume: resuming },
      });
      if (resuming) {
        const projection = harness.projection();
        harness.setProjection({
          ...projection,
          messages: projection.messages.map((message) =>
            message.id === "original-unsent-message"
              ? { ...message, text: "/goal all tests pass" }
              : message,
          ),
        });
      }
      harness.tryHandlePromptCommand.mockReturnValue(Effect.succeed(false));
      yield* harness.start;
      expect(harness.startTurn.mock.calls[0]?.[0].message.text).toBe("/goal all tests pass");
    }),
);

effectIt.effect.each(["before-start", "during-fork"] as const)(
  "recovers a planned native fork after the parent rolls back %s",
  (rollback) =>
    Effect.gen(function* () {
      const harness = makeLocalCommandHarness({
        text: "Continue from the selected turn",
        sideChat: {
          contextRun: "current",
          nativeForkFrom: "idle",
          sourceRolledBack: rollback === "before-start",
        },
      });
      const parentThreadId = ThreadId.make("side-chat-parent");
      let parent = {
        ...harness.projection(),
        ...(yield* harness.getThreadRecords(parentThreadId, [
          "runs",
          "attempts",
          "providerThreads",
          "providerTurns",
          "turnItems",
        ])),
      };
      const selectedRun = parent.runs[0]!;
      const earlierRun = {
        ...selectedRun,
        id: RunId.make("side-chat-kept-run"),
        ordinal: 1,
        activeAttemptId: null,
        status: "completed" as const,
      };
      const items = [earlierRun, selectedRun].map((sourceRun, ordinal) => ({
        type: "user_message" as const,
        id: TurnItemId.make(`parent-item-${ordinal}`),
        threadId: parentThreadId,
        runId: sourceRun.id,
        nodeId: null,
        providerThreadId: sourceRun.providerThreadId,
        providerTurnId: null,
        nativeItemRef: null,
        parentItemId: null,
        ordinal,
        status: "completed" as const,
        title: null,
        startedAt: parent.updatedAt,
        completedAt: parent.updatedAt,
        updatedAt: parent.updatedAt,
        createdBy: "user" as const,
        creationSource: "server" as const,
        messageId: MessageId.make(`parent-message-${ordinal}`),
        text: ordinal === 0 ? "KEPT_HISTORY" : "ROLLED_BACK_HISTORY",
        inputIntent: "turn_start" as const,
        attachments: [],
      }));
      parent = {
        ...parent,
        runs: [
          earlierRun,
          ...parent.runs.map((sourceRun) => ({ ...sourceRun, ordinal: sourceRun.ordinal + 1 })),
        ],
        turnItems: items,
      };
      harness.getThreadRecords.mockImplementation((id) =>
        Effect.succeed(id === parentThreadId ? parent : harness.projection()),
      );
      harness.forkThread.mockImplementation(() =>
        Effect.sync(() => {
          parent = {
            ...parent,
            runs: parent.runs.map((sourceRun) =>
              sourceRun.id === selectedRun.id ? { ...sourceRun, status: "rolled_back" } : sourceRun,
            ),
          };
        }).pipe(
          Effect.andThen(
            Effect.fail(
              new ProviderAdapter.ProviderAdapterForkThreadError({
                driver: ProviderDriverKind.make("codex"),
                providerThreadId: ProviderThreadId.make("side-chat-parent-provider-thread"),
                cause: "Selected native turn was removed by rollback",
              }),
            ),
          ),
        ),
      );

      yield* harness.start;

      expect(harness.forkThread).toHaveBeenCalledTimes(rollback === "before-start" ? 0 : 1);
      expect(harness.projection().contextTransfers).toMatchObject([
        { id: "side-chat-fork", status: "resolved_portable" },
      ]);
      expect(harness.startTurn.mock.calls[0]?.[0].message.text).toContain("PARENT_HISTORY");
      expect(harness.projection().providerThreads[0]?.handoffIds).toEqual([
        "side-chat-fork-context",
      ]);
      expect(harness.settledRuns).toEqual([]);
      expect(
        harness.prepareProviderHandoff.mock.calls[0]?.[0].items.map((item) => item.id),
      ).toEqual([items[0]!.id]);
    }),
);

effectIt.effect.each([
  { runStatus: "failed", turnStatus: "completed" },
  { runStatus: "completed", turnStatus: "completed" },
  { runStatus: "failed", turnStatus: "running", differentThread: true },
  { runStatus: "failed", turnStatus: "running", liveSession: false },
  { runStatus: "failed", turnStatus: "interrupted", interruptFailure: true },
] as const)("continues without interrupting when recovery does not apply: %j", (previousTurn) =>
  Effect.gen(function* () {
    const harness = makeLocalCommandHarness({ text: "Continue", previousTurn });

    yield* harness.start;

    expect(harness.interruptTurn).not.toHaveBeenCalled();
    expect(harness.projection().runs.at(-1)?.status).toBe("running");
  }),
);

effectIt.effect("leaves delegated children to their own runs when the parent starts a turn", () =>
  Effect.gen(function* () {
    const harness = makeLocalCommandHarness({
      text: "Continue",
      previousTurn: { runStatus: "completed", turnStatus: "completed" },
    });
    const projection = harness.projection();
    const completedChild = (origin: "provider_native" | "app_owned") => ({
      id: NodeId.make(`node:${origin}`),
      threadId: projection.thread.id,
      runId: projection.runs[0]!.id,
      parentNodeId: NodeId.make(`node:${origin}:parent`),
      origin,
      createdBy: "agent" as const,
      driver: ProviderDriverKind.make("codex"),
      providerInstanceId: ProviderInstanceId.make("codex"),
      providerThreadId: ProviderThreadId.make(`provider-thread:${origin}`),
      childThreadId: ThreadId.make(`thread:${origin}`),
      nativeTaskRef: null,
      prompt: "work",
      title: null,
      model: null,
      status: "completed" as const,
      result: "done",
      startedAt: null,
      completedAt: null,
      updatedAt: projection.updatedAt,
    });
    harness.setProjection({
      ...projection,
      subagents: [completedChild("provider_native"), completedChild("app_owned")],
    });

    yield* harness.start;

    // A delegated child thread has its own run on the shared session; a parent run that also
    // owns it ingests every one of the child's later items a second time.
    expect(harness.startRootRun.mock.calls[0]?.[0]).toMatchObject({
      relatedThreadIds: [ThreadId.make("thread:provider_native")],
      relatedProviderThreadIds: [ProviderThreadId.make("provider-thread:provider_native")],
    });
  }),
);

effectIt.effect("does not start another turn when abandoned-turn cleanup fails", () =>
  Effect.gen(function* () {
    const harness = makeLocalCommandHarness({
      text: "Continue",
      previousTurn: { runStatus: "failed", turnStatus: "running", interruptFailure: true },
    });

    yield* harness.start;

    expect(harness.interruptTurn).toHaveBeenCalledOnce();
    expect(harness.startRootRun).not.toHaveBeenCalled();
    expect(harness.projection().runs.at(-1)?.status).toBe("failed");
  }),
);

effectIt.effect("retries abandoned-turn cleanup without failing the continuation early", () =>
  Effect.gen(function* () {
    const harness = makeLocalCommandHarness({
      text: "Continue",
      previousTurn: { runStatus: "failed", turnStatus: "running", interruptFailure: true },
    });

    const error = yield* harness.startWithRetry.pipe(Effect.flip);

    expect(error._tag).toBe("ProviderTurnStartError");
    expect(harness.projection().runs.at(-1)?.status).toBe("starting");
    expect(harness.open).not.toHaveBeenCalled();
  }),
);

effectIt.effect("does not start the continuation if recording recovery fails", () =>
  Effect.gen(function* () {
    const harness = makeLocalCommandHarness({
      text: "Continue",
      previousTurn: { runStatus: "failed", turnStatus: "running" },
      writeFailure: new Error("database unavailable"),
    });

    const error = yield* harness.start.pipe(Effect.flip);

    expect(error._tag).toBe("ProviderTurnStartError");
    expect(harness.projection().runs.at(-1)?.status).toBe("starting");
    expect(harness.projection().providerTurns[0]?.status).toBe("running");
    expect(harness.open).not.toHaveBeenCalled();
  }),
);

effectIt.effect("does not resume a continuation stopped while recovery was in flight", () =>
  Effect.gen(function* () {
    const harness = makeLocalCommandHarness({
      text: "Continue",
      previousTurn: { runStatus: "failed", turnStatus: "running", interruptCurrentRun: true },
    });

    yield* harness.start;

    expect(harness.projection().runs.at(-1)?.status).toBe("interrupted");
    expect(harness.open).not.toHaveBeenCalled();
  }),
);

effectIt.effect("does not start a run whose state changed while recovery was read", () =>
  Effect.gen(function* () {
    const release = yield* Deferred.make<void>();
    const readEntered = yield* Deferred.make<void>();
    const harness = makeLocalCommandHarness({ text: "Continue" });
    const read = harness.getRuntimeRecoveryProjection.getMockImplementation()!;
    harness.getRuntimeRecoveryProjection.mockImplementationOnce(() => {
      const snapshot = read(harness.projection().thread.id);
      return Deferred.succeed(readEntered, undefined).pipe(
        Effect.andThen(Deferred.await(release)),
        Effect.andThen(snapshot),
      );
    });
    const startup = yield* harness.start.pipe(Effect.forkChild({ startImmediately: true }));
    yield* Deferred.await(readEntered);
    expect(harness.open).not.toHaveBeenCalled();
    expect(harness.startRootRun).not.toHaveBeenCalled();
    const projection = harness.projection();
    const updated = {
      ...projection,
      runs: projection.runs.map((run) => ({ ...run, status: "running" as const })),
    };
    harness.setProjection(updated);
    yield* Deferred.succeed(release, undefined);
    yield* Fiber.join(startup);
    expect(harness.open).not.toHaveBeenCalled();
    expect(harness.startRootRun).not.toHaveBeenCalled();
    expect(harness.events).toEqual([]);
    expect(harness.projection()).toEqual(updated);
  }),
);

// regression: #15784 superseded provider startups kept running
effectIt.effect.each([
  { boundary: "policy resolution", loss: "replaced" },
  { boundary: "session opening", loss: "interrupted" },
])("does not continue startup when $loss during $boundary", ({ boundary, loss }) =>
  Effect.gen(function* () {
    const entered = yield* Deferred.make<void>();
    const release = yield* Deferred.make<void>();
    const gate = Deferred.succeed(entered, undefined).pipe(Effect.andThen(Deferred.await(release)));
    const harness = makeLocalCommandHarness({ text: "Continue" });
    const projection = harness.projection();
    const providerThread = projection.providerThreads[0]!;
    const ensureThread = vi.fn(() => Effect.succeed(providerThread));
    const resumeThread = vi.fn(() => Effect.succeed(providerThread));
    const forkThread = vi.fn(() => Effect.succeed(providerThread));
    harness.open.mockReturnValue(
      (boundary === "session opening" ? gate : Effect.void).pipe(
        Effect.as({
          driver: providerThread.driver,
          ensureThread,
          resumeThread,
          forkThread,
        } as never),
      ),
    );
    if (boundary === "policy resolution") {
      harness.resolveRuntimePolicy.mockReturnValue(
        gate.pipe(Effect.as({ cwd: "/tmp/native-account-command" } as never)),
      );
    }

    const startup = yield* harness.start.pipe(Effect.forkChild({ startImmediately: true }));
    yield* Deferred.await(entered);
    const current = harness.projection();
    const replacementId = RunAttemptId.make("replacement-attempt");
    const updated = {
      ...current,
      runs: current.runs.map((candidate) =>
        loss === "replaced"
          ? { ...candidate, activeAttemptId: replacementId }
          : { ...candidate, status: "interrupted" as const, completedAt: current.updatedAt },
      ),
      attempts:
        loss === "replaced"
          ? [...current.attempts, { ...current.attempts[0]!, id: replacementId, attemptOrdinal: 2 }]
          : current.attempts,
    };
    harness.setProjection(updated);
    yield* Deferred.succeed(release, undefined);
    yield* Fiber.join(startup);

    expect(harness.open).toHaveBeenCalledTimes(boundary === "session opening" ? 1 : 0);
    expect(ensureThread).not.toHaveBeenCalled();
    expect(resumeThread).not.toHaveBeenCalled();
    expect(forkThread).not.toHaveBeenCalled();
    expect(harness.startRootRun).not.toHaveBeenCalled();
    expect(harness.writeIfRunCurrent).not.toHaveBeenCalled();
    expect(harness.events).toEqual([]);
    expect(harness.projection()).toEqual(updated);
  }),
);

effectIt.effect("starts another provider in the same folder while a turn is pending", () =>
  Effect.gen(function* () {
    const turnEntered = yield* Deferred.make<void>();
    const releaseTurn = yield* Deferred.make<void>();
    const first = makeLocalCommandHarness({
      text: "Continue",
      failReadsAfterRunning: true,
    });
    const second = makeLocalCommandHarness({
      text: "Continue",
      failReadsAfterRunning: true,
    });
    first.startRootRun.mockImplementation(() =>
      Deferred.succeed(turnEntered, undefined).pipe(Effect.andThen(Deferred.await(releaseTurn))),
    );
    const pending = yield* first.start.pipe(Effect.forkChild({ startImmediately: true }));
    yield* Deferred.await(turnEntered);
    yield* second.start;
    expect(second.startRootRun).toHaveBeenCalledOnce();
    expect(second.projection().runs.at(-1)?.status).toBe("running");
    yield* Deferred.succeed(releaseTurn, undefined);
    yield* Fiber.join(pending);
  }),
);

effectIt.effect("fails a starting run when its recovery state cannot be read", () =>
  Effect.gen(function* () {
    const harness = makeLocalCommandHarness({
      text: "Continue",
      recoveryReadFailure: "stored turn item no longer decodes",
    });

    yield* harness.start.pipe(Effect.ignore);

    expect(harness.open).not.toHaveBeenCalled();
    expect(harness.startRootRun).not.toHaveBeenCalled();
    const projection = harness.projection();
    expect(projection.runs.at(-1)).toMatchObject({ status: "failed", startedAt: null });
    expect(projection.attempts[0]).toMatchObject({ status: "failed", startedAt: null });
    expect(projection.nodes[0]).toMatchObject({ status: "failed", startedAt: null });
    expect(projection.turnItems).toMatchObject([{ type: "error", status: "failed" }]);
  }),
);

effectIt.effect("terminalizes a starting run when its provider session cannot open", () =>
  Effect.gen(function* () {
    const harness = makeLocalCommandHarness({
      text: "Continue",
      openFailure: new Error("DESCRIPTION is not valid ACP JSON"),
    });

    yield* harness.start;

    expect(harness.open).toHaveBeenCalledOnce();
    expect(harness.startRootRun).not.toHaveBeenCalled();
    expect(harness.writeIfRunCurrent).toHaveBeenCalledWith(
      expect.objectContaining({
        activeAttemptId: harness.attemptId,
        expectedStatus: "starting",
      }),
    );
    const projection = harness.projection();
    expect(projection.runs.at(-1)).toMatchObject({ status: "failed", startedAt: null });
    expect(harness.settledRuns).toEqual(["failed"]);
    expect(projection.attempts[0]).toMatchObject({ status: "failed", startedAt: null });
    expect(projection.nodes[0]).toMatchObject({ status: "failed", startedAt: null });
    expect(projection.turnItems).toMatchObject([
      {
        type: "error",
        status: "failed",
        failure: {
          class: "provider_error",
          message: "DESCRIPTION is not valid ACP JSON",
        },
      },
    ]);
  }),
);

effectIt.effect("leaves the run starting when a session-open failure will be retried", () =>
  Effect.gen(function* () {
    const harness = makeLocalCommandHarness({
      text: "Continue",
      openFailure: new Error("provider session rejected"),
    });

    const error = yield* harness.startWithRetry.pipe(Effect.flip);

    expect(error._tag).toBe("ProviderTurnStartError");
    expect(harness.writeIfRunCurrent).not.toHaveBeenCalled();
    expect(harness.projection().runs.at(-1)?.status).toBe("starting");
  }),
);

effectIt.effect("fails rather than retries a provider thread request with an unknown outcome", () =>
  Effect.gen(function* () {
    const harness = makeLocalCommandHarness({
      text: "Continue",
      ensureThreadFailure: { _tag: "CodexAppServerUnresponsiveError", method: "thread/start" },
    });

    yield* harness.startWithRetry;

    expect(harness.startRootRun).not.toHaveBeenCalled();
    expect(harness.projection().runs.at(-1)?.status).toBe("failed");
  }),
);

effectIt.effect("fails rather than starts a fresh thread when a resume outcome is unknown", () =>
  Effect.gen(function* () {
    const harness = makeLocalCommandHarness({
      text: "Continue",
      resumeFailure: new ProviderAdapter.ProviderAdapterEventStreamError({
        driver: ProviderDriverKind.make("codex"),
        providerSessionId: ProviderSessionId.make("resume-provider-session"),
        cause: { _tag: "CodexAppServerUnresponsiveError", method: "thread/resume" },
      }),
    });

    const exit = yield* Effect.exit(harness.startWithRetry);

    expect(exit._tag).toBe("Success");
    expect(harness.fallbackEnsureThread).not.toHaveBeenCalled();
    expect(harness.startRootRun).not.toHaveBeenCalled();
    expect(harness.projection().runs.at(-1)?.status).toBe("failed");
  }),
);

effectIt.effect("fails the run without a retry when the provider needs sign-in", () =>
  Effect.gen(function* () {
    const harness = makeLocalCommandHarness({
      text: "Continue",
      openFailure: new ProviderAdapter.ProviderAdapterOpenSessionError({
        driver: ProviderDriverKind.make("antigravity"),
        providerSessionId: ProviderSessionId.make("new-provider-session"),
        requiresSignIn: true,
      }),
    });

    yield* harness.startWithRetry;

    expect(harness.open).toHaveBeenCalledOnce();
    expect(harness.projection().runs.at(-1)?.status).toBe("failed");
    expect(harness.projection().turnItems).toMatchObject([
      {
        type: "error",
        status: "failed",
        failure: {
          class: "provider_error",
          message: "Failed to open antigravity provider session new-provider-session.",
        },
      },
    ]);
  }),
);

effectIt.effect("does not terminalize a provider-session open interruption", () =>
  Effect.gen(function* () {
    const harness = makeLocalCommandHarness({ text: "Continue", interruptOpen: true });

    const exit = yield* Effect.exit(harness.start);

    expect(exit._tag).toBe("Failure");
    if (exit._tag === "Failure") {
      expect(Cause.hasInterruptsOnly(exit.cause)).toBe(true);
    }
    expect(harness.writeIfRunCurrent).not.toHaveBeenCalled();
    expect(harness.startRootRun).not.toHaveBeenCalled();
    expect(harness.projection().runs.at(-1)?.status).toBe("starting");
    expect(harness.events).toEqual([]);
  }),
);

effectIt.effect("does not overwrite a run interrupted while its provider session opens", () =>
  Effect.gen(function* () {
    const harness = makeLocalCommandHarness({
      text: "Continue",
      openFailure: new Error("provider session rejected"),
      interruptRunBeforeOpenFailure: true,
    });

    yield* harness.start;

    expect(harness.writeIfRunCurrent).toHaveBeenCalledOnce();
    expect(harness.startRootRun).not.toHaveBeenCalled();
    const projection = harness.projection();
    expect(projection.runs.at(-1)?.status).toBe("interrupted");
    expect(harness.settledRuns).toEqual([]);
    expect(projection.attempts[0]?.status).toBe("pending");
    expect(projection.nodes[0]?.status).toBe("pending");
    expect(projection.turnItems).toEqual([]);
    expect(harness.events).toEqual([]);
  }),
);

effectIt.effect("checks the run's status without loading the thread's history", () =>
  Effect.gen(function* () {
    const harness = makeLocalCommandHarness({
      text: "Continue",
      previousTurn: { runStatus: "completed", turnStatus: "completed" },
    });

    yield* harness.start;

    const controls = harness.startRootRun.mock.calls[0]?.[0];
    expect(controls).toBeDefined();
    if (controls === undefined) return;
    expect(yield* controls.shouldStartProviderTurn!()).toBe(true);
    expect(yield* controls.shouldFinalizeRun!()).toBe(true);
    // Each check needs one run row; the recovery projection reads every run and open turn item.
    // The one read left is the start's inherited background items snapshot, not a status check.
    expect(
      harness.getRuntimeRecoveryProjection.mock.calls.length,
      "recovery projection reads beyond the inherited background items snapshot",
    ).toBe(1);
  }),
);

effectIt.effect("fails the run instead of replacing a native thread another client holds", () =>
  Effect.gen(function* () {
    const detail = "This conversation is open in another Codex client.";
    const harness = makeLocalCommandHarness({
      text: "Continue",
      resumeFailure: new ProviderAdapter.ProviderAdapterThreadInUseError({
        driver: ProviderDriverKind.make("codex"),
        providerThreadId: ProviderThreadId.make("new-provider-thread"),
        detail,
        cause: new Error("thread native-resume-thread already has an active writer"),
      }),
    });

    const exit = yield* Effect.exit(harness.start);

    expect(harness.fallbackEnsureThread).not.toHaveBeenCalled();
    expect(exit._tag).toBe("Success");
    expect(harness.startRootRun).not.toHaveBeenCalled();
    const projection = harness.projection();
    expect(projection.providerThreads.at(-1)?.nativeThreadRef?.nativeId).toBe(
      "native-resume-thread",
    );
    expect(projection.contextHandoffs).toEqual([]);
    expect(projection.runs.at(-1)).toMatchObject({ status: "failed", startedAt: null });
    expect(projection.turnItems).toMatchObject([
      {
        type: "error",
        title: "Provider turn failed to start",
        failure: { class: "provider_error", message: detail },
      },
    ]);
  }),
);

effectIt.effect("does not mistake a failed state read for a superseded run", () =>
  Effect.gen(function* () {
    const harness = makeLocalCommandHarness({ text: "Continue", failReadsAfterRunning: true });

    yield* harness.start;

    expect(harness.projection().runs.at(-1)?.status).toBe("running");
    const controls = harness.startRootRun.mock.calls[0]?.[0];
    expect(controls).toBeDefined();
    if (controls === undefined) return;
    const startCheck = yield* Effect.flip(controls.shouldStartProviderTurn!());
    const finalizeCheck = yield* Effect.flip(controls.shouldFinalizeRun!());
    expect(startCheck._tag).toBe("ProjectionStoreReadError");
    expect(finalizeCheck._tag).toBe("ProjectionStoreReadError");
  }),
);

effectIt.effect.each(["not_loaded", "error"] as const)(
  "signs out the existing native provider before opening the newly selected provider with status %s",
  (providerThreadStatus) =>
    Effect.gen(function* () {
      const harness = makeLocalCommandHarness({ text: "/logout", previousNativeSession: true });
      const initial = harness.projection();
      harness.setProjection({
        ...initial,
        providerThreads: initial.providerThreads.map((thread) =>
          thread.id === "new-provider-thread"
            ? { ...thread, status: providerThreadStatus }
            : thread,
        ),
      });

      yield* harness.start;
      yield* harness.start;

      expect(harness.tryHandlePromptCommand).toHaveBeenCalledExactlyOnceWith({
        instanceId: harness.oldInstanceId,
        text: "/logout",
        hasAttachments: false,
        sentByPerson: true,
      });
      expect(harness.open).not.toHaveBeenCalled();
      expect(harness.startRootRun).not.toHaveBeenCalled();
      const projection = harness.projection();
      expect(projection.runs.at(-1)?.status).toBe("completed");
      expect(projection.attempts[0]?.status).toBe("completed");
      expect(projection.nodes[0]?.status).toBe("completed");
      expect(projection.turnItems).toMatchObject([
        {
          type: "command_execution",
          title: "Provider signed out",
          output: "Provider signed out",
          status: "completed",
        },
      ]);
      expect(projection.providerTurns).toEqual([]);
      expect(projection.checkpoints).toEqual([]);
      expect(
        projection.providerThreads.find((thread) => thread.id === "new-provider-thread")?.status,
      ).toBe(providerThreadStatus);
    }),
);

effectIt.effect.each([
  { name: "an agent", createdBy: "agent" as const },
  // A scheduled delivery keeps its task author's createdBy.
  { name: "a scheduled task", scheduledTaskId: ScheduledTaskId.make("task") },
])("does not let $name sign a provider out", ({ name: _name, ...sender }) =>
  Effect.gen(function* () {
    const harness = makeLocalCommandHarness({
      text: "/logout",
      ...sender,
      previousNativeSession: true,
    });

    yield* harness.start;

    expect(harness.tryHandlePromptCommand).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ sentByPerson: false }),
    );
  }),
);

for (const previousMessages of [[], ["/compact", " /COMPACT "]]) {
  effectIt.effect(
    `rejects compaction without conversation context after ${previousMessages.length} prior compactions`,
    () =>
      Effect.gen(function* () {
        const harness = makeLocalCommandHarness({ text: "/compact", previousMessages });

        yield* harness.start;

        expect(harness.open).not.toHaveBeenCalled();
        expect(harness.tryHandlePromptCommand).not.toHaveBeenCalled();
        expect(harness.startRootRun).not.toHaveBeenCalled();
        expect(harness.projection().runs.at(-1)?.status).toBe("failed");
        expect(harness.projection().turnItems).toMatchObject([
          {
            type: "error",
            failure: {
              class: "validation_error",
              message: "Start a conversation before compacting this thread.",
            },
          },
        ]);
      }),
  );
}

effectIt.effect("rejects citation expansion before opening a provider session", () =>
  Effect.gen(function* () {
    const marker = serializeAssistantCitation({
      version: 2,
      threadId: ThreadId.make("thread"),
      messageId: MessageId.make("assistant"),
      text: "\u0001".repeat(8_000),
      start: 0,
      end: 8_000,
      prefix: "",
      suffix: "",
    });
    const text = "x".repeat(80_000) + marker;
    expect(text.length).toBeLessThan(PROVIDER_SEND_TURN_MAX_INPUT_CHARS);
    expect(expandAssistantCitationsForProvider(text).length).toBeGreaterThan(
      PROVIDER_SEND_TURN_MAX_INPUT_CHARS,
    );
    const harness = makeLocalCommandHarness({ text });
    yield* harness.start;
    expect(harness.open).not.toHaveBeenCalled();
    expect(harness.startTurn).not.toHaveBeenCalled();
    expect(harness.projection().runs.at(-1)?.status).toBe("failed");
    expect(harness.projection().turnItems).toMatchObject([
      {
        type: "error",
        failure: { class: "validation_error", message: expect.stringContaining("120,000") },
      },
    ]);
    expect(harness.projection().messages[0]?.text).toBe(text);
  }),
);

effectIt.effect("provides the selected job application only to its own provider turn", () =>
  Effect.gen(function* () {
    const record = {
      id: "12111111-2222-4333-8444-555555555555",
      revision: 0,
      company: "Orbit",
      position: "Designer",
      status: "draft" as const,
      contact: "",
      deadline: "",
      posting: "Accessible design",
      notes: "",
    };
    const first = yield* saveApplication(record);
    if (typeof first === "string") throw new Error(first);
    expect(first.revision).toBe(1);
    yield* saveApplication({
      ...record,
      id: "12111111-2222-4333-8444-555555555556",
      position: "Engineer",
      notes: "Other application",
    });
    const harness = makeLocalCommandHarness({
      text: "Help with this role",
      applicationId: record.id,
    });
    yield* harness.start;
    const prompt = harness.startTurn.mock.calls[0]?.[0].message.text;
    expect(prompt).toContain("Accessible design");
    expect(prompt).not.toContain("Other application");
    expect(prompt).toContain("Help with this role");
    expect(harness.projection().messages[0]?.text).toBe("Help with this role");
    expect(yield* saveApplication(record)).toBe("conflict");
    const updated = yield* saveApplication({ ...record, revision: 1, notes: "Meeting" });
    if (typeof updated === "string") throw new Error(updated);
    expect(updated.revision).toBe(2);
    expect(applicationContext(first, first)).toBe("");
    expect(applicationContext(updated, first)).toContain("Meeting");
    expect(applicationContext(updated, first)).not.toContain("Accessible design");
  }).pipe(Effect.provide(SqlitePersistence.layerMemory)),
);

const applicationForBackground = {
  id: "12111111-2222-4333-8444-555555555555",
  revision: 0,
  company: "Orbit",
  position: "Designer",
  status: "draft" as const,
  contact: "",
  deadline: "",
  posting: "Nordlicht-45",
  notes: "",
};
const firstRole = {
  id: "11111111-2222-4333-8444-555555555555",
  text: "Studio",
  note: "Fünf Personen\nProjekt Übersee-82",
};
const secondRole = {
  id: "12222222-2222-4333-8444-555555555556",
  text: "Studio",
  note: "Nur intern-77",
};

effectIt.effect("keeps application context pending when opening the provider is interrupted", () =>
  Effect.gen(function* () {
    const app = applicationForBackground;
    yield* saveApplication(app);
    const target = { applicationId: app.id, chatId: "interrupted-application-chat" };
    const aborted = makeLocalCommandHarness({ ...target, text: "Cancel" });
    aborted.open.mockReturnValue(Effect.interrupt);
    const exit = yield* Effect.exit(aborted.start);
    expect(exit._tag).toBe("Failure");
    if (exit._tag === "Failure") {
      expect(Cause.hasInterruptsOnly(exit.cause)).toBe(true);
    }
    expect(aborted.startTurn).not.toHaveBeenCalled();
    const context = yield* manageContext({
      action: "chatContext",
      applicationId: app.id,
      threadId: target.chatId,
      mode: "read",
    });
    expect(context.receipt).toBeNull();

    const retry = makeLocalCommandHarness({ ...target, text: "Try again" });
    yield* retry.start;
    expect(retry.startTurn.mock.calls[0]?.[0].message.text).toContain(app.posting);
  }).pipe(Effect.provide(SqlitePersistence.layerMemory)),
);

effectIt.effect("never injects application data into opted-out, scheduled or system prompts", () =>
  Effect.gen(function* () {
    const app = applicationForBackground;
    yield* saveApplication(app);
    const target = {
      action: "chatContext",
      applicationId: app.id,
      threadId: "private-chat",
    } as const;
    yield* manageContext({ ...target, mode: "off" });
    for (const options of [
      { chatId: target.threadId },
      { chatId: "automatic", scheduledTaskId: ScheduledTaskId.make("task") },
      { chatId: "system", createdBy: "system" as const },
    ]) {
      const harness = makeLocalCommandHarness({
        text: "Just the message",
        applicationId: app.id,
        ...options,
      });
      yield* harness.start;
      const text = harness.startTurn.mock.calls[0]?.[0].message.text;
      expect(text).toContain("Just the message");
      expect(text).not.toContain(app.posting);
      expect(text).not.toContain("savedCV");
    }
    expect((yield* manageContext({ ...target, mode: "read" })).receipt).toBeNull();
  }).pipe(Effect.provide(SqlitePersistence.layerMemory)),
);

effectIt.effect(
  "applicant background reaches only the correct provider, including PDF exclusions",
  () =>
    Effect.gen(function* () {
      const store = yield* makeStore;
      const first = applicationForBackground;
      const second = {
        ...first,
        id: "13111111-2222-4333-8444-555555555555",
        posting: "Westwind-99",
      };
      yield* saveApplication(first);
      yield* saveApplication(second);
      yield* store.putImport({
        baseId: null,
        id: first.id,
        kind: "cv",
        format: "tex",
        data: "",
        main: null,
        revision: 0,
        draft: {
          name: "Layout",
          mappings: [],
          reviewing: true,
          profile: {
            revision: 0,
            fields: [
              { key: "experience", label: "Roles", entries: [firstRole, secondRole] },
              { key: "phone", label: "Phone", entries: ["PRIVATE-123"] },
            ],
          },
        },
      });
      yield* store.changeImport({ id: first.id, revision: 1 }, { proof: "fixture" });
      yield* store.approve({ id: first.id, revision: 2 });
      yield* store.save(first.id, "cv", {
        revision: 0,
        templateId: first.id,
        fields: [
          { key: "experience", label: "Roles", entries: ["First-CV-21", "Masked-33"], hidden: [1] },
        ],
      });
      for (const app of [first, second]) {
        const harness = makeLocalCommandHarness({ text: "Help me", applicationId: app.id });
        yield* harness.start;
        const prompt = harness.startTurn.mock.calls[0]?.[0].message.text;
        expect(prompt).toContain(app.posting);
        expect(prompt).not.toContain(app === first ? second.posting : first.posting);
        expect(prompt).toContain(JSON.stringify(firstRole));
        expect(prompt).toContain(JSON.stringify(secondRole));
        expect(prompt).not.toContain("PRIVATE-123");
        expect(prompt?.includes("First-CV-21")).toBe(app === first);
        expect(prompt?.includes("Masked-33")).toBe(app === first);
        expect(harness.projection().messages[0]?.text).toBe("Help me");
      }
      const settings = {
        action: "chatContext",
        applicationId: first.id,
        threadId: "thread-native-account-command",
      } as const;
      const receipt = yield* manageContext({ ...settings, mode: "read" });
      expect(receipt.receipt?.sources.cv).toBe(1);
      expect(receipt.receipt?.sources.cover).toBe(0);
      const continued = makeLocalCommandHarness({ text: "Continue", applicationId: first.id });
      yield* continued.start;
      expect(continued.startTurn.mock.calls[0]?.[0].message.text).toBe("Continue");
      yield* manageContext({ ...settings, mode: "off" });
      const off = makeLocalCommandHarness({ text: "Without context", applicationId: first.id });
      yield* off.start;
      expect(off.startTurn.mock.calls[0]?.[0].message.text).toBe("Without context");
      const general = makeLocalCommandHarness({ text: "Other chat", generalChat: true });
      yield* general.start;
      expect(general.startTurn.mock.calls[0]?.[0].message.text).toBe("Other chat");
      yield* store.saveProfile({
        revision: 1,
        fields: [
          {
            key: "experience",
            label: "Roles",
            entries: [
              { ...secondRole, note: "" },
              { ...firstRole, text: "Studio West", note: "New-44" },
            ],
          },
        ],
      });
      yield* store.save(first.id, "cover", {
        revision: 0,
        templateId: first.id,
        fields: [
          { key: "text:Letter", label: "Letter", entries: ["Cover-92"] },
          { key: "recipientAddress", label: "Address", entries: ["Private-11"] },
        ],
      });
      yield* manageContext({ ...settings, mode: "next" });
      const refresh = makeLocalCommandHarness({ text: "Refresh", applicationId: first.id });
      yield* refresh.start;
      expect(refresh.startTurn.mock.calls[0]?.[0].message.text).toContain("New-44");
      expect(refresh.startTurn.mock.calls[0]?.[0].message.text).toContain("Cover-92");
      expect(refresh.startTurn.mock.calls[0]?.[0].message.text).not.toContain("Private-11");
      expect((yield* manageContext({ ...settings, mode: "read" })).receipt?.sources.cover).toBe(1);
      const updated = makeLocalCommandHarness({
        text: "Again",
        applicationId: first.id,
        chatId: "another-application-chat",
      });
      yield* updated.start;
      const prompt = updated.startTurn.mock.calls[0]?.[0].message.text;
      expect(prompt).toContain("New-44");
      expect(prompt).not.toContain("Übersee-82");
      expect(prompt).not.toContain("Nur intern-77");
    }).pipe(Effect.provide(SqlitePersistence.layerMemory)),
);

for (const reason of ["oversize", "unreadable"]) {
  effectIt.effect("applicant background fails visibly before a provider call when " + reason, () =>
    Effect.gen(function* () {
      const app = applicationForBackground;
      yield* saveApplication(app);
      const sql = yield* SqlClient.SqlClient;
      const fields = [
        { key: "experience", label: "Roles", entries: [{ ...firstRole, note: "x".repeat(8000) }] },
      ];
      const data = reason === "oversize" ? JSON.stringify(fields) : "invalid";
      yield* sql`UPDATE paperkite_profile SET fields=${data} WHERE id=1`;
      const harness = makeLocalCommandHarness({
        text: reason === "oversize" ? "x".repeat(115000) : "Hello",
        applicationId: app.id,
      });
      yield* harness.start;
      expect(harness.startTurn).not.toHaveBeenCalled();
      expect(harness.projection().runs.at(-1)?.status).toBe("failed");
      expect(harness.projection().turnItems).toMatchObject([
        {
          type: "error",
          failure: {
            message: expect.stringContaining(reason === "oversize" ? "120,000" : "profile"),
          },
        },
      ]);
    }).pipe(Effect.provide(SqlitePersistence.layerMemory)),
  );
}
