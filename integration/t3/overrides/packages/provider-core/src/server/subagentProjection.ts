import type {
  EventId,
  MessageId,
  ModelSelection,
  NodeId,
  OrchestrationV2AppThread,
  OrchestrationV2Actor,
  OrchestrationV2ConversationMessage,
  OrchestrationV2CreationSource,
  OrchestrationV2DomainEvent,
  OrchestrationV2ExecutionNode,
  OrchestrationV2Subagent,
  OrchestrationV2ProviderRef,
  OrchestrationV2Run,
  OrchestrationV2ThreadProjection,
  OrchestrationV2TurnItem,
  ProviderInstanceId,
  ProviderThreadId,
  ProviderTurnId,
  ThreadId,
  TurnItemId,
} from "@t3tools/contracts";
import { backgroundWorkHoldsCompletion } from "@t3tools/shared/orchestrationV2PendingBackgroundWork";
import { runRanAfter } from "@t3tools/shared/orchestrationV2ThreadError";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import { derive } from "./IdAllocator.ts";
import { isOrchestrationV2WorkActive, latestProviderTurnForAttempt } from "@t3tools/contracts";
import { replaceFields, type PickVariantFields, type ReplaceFields } from "./projectionTypes.ts";

type ResultTurnItem = PickVariantFields<
  OrchestrationV2TurnItem,
  "type" | "id" | "runId" | "ordinal" | "text" | "messageId" | "message" | "failure"
>;
type ResultProjection = {
  readonly messages: ReadonlyArray<
    Pick<
      OrchestrationV2ConversationMessage,
      "id" | "runId" | "role" | "text" | "createdAt" | "updatedAt" | "notification"
    >
  >;
  readonly turnItems: ReadonlyArray<ResultTurnItem>;
  readonly providerTurns: OrchestrationV2ThreadProjection["providerTurns"];
};
type CleanupTurnItem = PickVariantFields<
  OrchestrationV2TurnItem,
  "type" | "id" | "runId" | "nodeId" | "status" | "subagentId" | "result"
>;
type CleanupSubagent = Pick<
  OrchestrationV2Subagent,
  "id" | "threadId" | "runId" | "origin" | "providerInstanceId" | "driver" | "status" | "result"
>;
type WrittenEvent = {
  readonly type: OrchestrationV2DomainEvent["type"];
  readonly payload: unknown;
};
type ProjectionEvent<Kind extends OrchestrationV2DomainEvent["type"], Payload> = Omit<
  Extract<OrchestrationV2DomainEvent, { readonly type: Kind }>,
  "payload"
> & { readonly payload: Payload };
type FinishedWork = {
  readonly status: "completed" | "failed" | "interrupted" | "cancelled";
  readonly completedAt: DateTime.Utc;
  readonly updatedAt: DateTime.Utc;
};

function finishWorkRecord<Record extends { readonly result: string | null }>(
  record: Record,
  fields: FinishedWork,
  result: string | null | undefined,
): ReplaceFields<Record, FinishedWork & { readonly result: string | null }>;
function finishWorkRecord(
  record: { readonly result: string | null },
  fields: FinishedWork,
  result: string | null | undefined,
) {
  return { ...record, ...fields, ...(result === undefined ? {} : { result }) };
}

function trimmed(value: string | null | undefined): string | undefined {
  const result = value?.trim();
  return result && result.length > 0 ? result : undefined;
}

export function subagentThreadTitle(input: {
  readonly parentTitle: string;
  readonly title?: string | null;
  readonly prompt: string;
  readonly ordinal: number;
}): string {
  const detail = trimmed(input.title) ?? trimmed(input.prompt);
  if (detail === undefined) {
    return `${input.parentTitle} subagent ${input.ordinal}`;
  }
  if (detail.length <= 72) return detail;
  let end = 69;
  const previous = detail.charCodeAt(end - 1);
  const next = detail.charCodeAt(end);
  if (previous >= 0xd800 && previous <= 0xdbff && next >= 0xdc00 && next <= 0xdfff) {
    end -= 1;
  }
  return `${detail.slice(0, end)}...`;
}

export function makeSubagentChildThread<
  Thread extends Pick<OrchestrationV2AppThread, "id" | "lineage"> & {
    readonly delegatedFrom?: unknown;
  } = OrchestrationV2AppThread,
>(input: {
  readonly parentThread: Thread;
  readonly childThreadId: ThreadId;
  readonly parentNodeId: NodeId;
  readonly activeProviderThreadId: ProviderThreadId | null;
  readonly providerInstanceId: ProviderInstanceId;
  readonly modelSelection: ModelSelection;
  readonly title: string;
  readonly now: DateTime.Utc;
  readonly createdBy: OrchestrationV2Actor;
  readonly creationSource: OrchestrationV2CreationSource;
}) {
  // The remote parent delegated the parent thread, not its subagents.
  const { delegatedFrom: _delegatedFrom, ...inherited } = input.parentThread;
  return {
    ...inherited,
    createdBy: input.createdBy,
    creationSource: input.creationSource,
    id: input.childThreadId,
    title: input.title,
    titleRegeneration: null,
    titleRenamed: false,
    linkedPullRequest: null,
    pullRequests: [],
    historyOrigin: undefined,
    providerInstanceId: input.providerInstanceId,
    modelSelection: input.modelSelection,
    activeProviderThreadId: input.activeProviderThreadId,
    lineage: {
      parentThreadId: input.parentThread.id,
      relationshipToParent: "subagent" as const,
      rootThreadId: input.parentThread.lineage.rootThreadId,
    },
    forkedFrom: {
      type: "node" as const,
      nodeId: input.parentNodeId,
    },
    createdAt: input.now,
    updatedAt: input.now,
    archivedAt: null,
    settledOverride: null,
    settledAt: null,
    snoozedUntil: null,
    snoozedAt: null,
    pinnedAt: null,
    pinOrderKey: null,
    autoSettleDisabledAt: null,
    // A guest link belongs to the thread it was made for.
    guestShare: null,
    lastVisitedAt: null,
    deletedAt: null,
  };
}

export function makeSubagentConversationArtifacts(input: {
  readonly messageId: MessageId;
  readonly senderThreadId?: ThreadId;
  readonly turnItemId: TurnItemId;
  readonly threadId: ThreadId;
  readonly rootNodeId: NodeId;
  readonly providerThreadId: ProviderThreadId | null;
  readonly providerTurnId: ProviderTurnId | null;
  readonly nativeItemRef: OrchestrationV2ProviderRef | null;
  readonly role: "user" | "assistant";
  readonly text: string;
  readonly workflowScript?: boolean;
  readonly ordinal: number;
  readonly now: DateTime.Utc;
}) {
  const message = {
    createdBy: "agent",
    creationSource: "provider",
    id: input.messageId,
    threadId: input.threadId,
    runId: null,
    nodeId: input.rootNodeId,
    role: input.role,
    ...(input.role === "user" && input.senderThreadId !== undefined
      ? { senderThreadId: input.senderThreadId }
      : {}),
    ...(input.role === "user" && input.workflowScript !== undefined
      ? { workflowScript: input.workflowScript }
      : {}),
    text: input.text,
    attachments: [],
    streaming: false,
    createdAt: input.now,
    updatedAt: input.now,
  } satisfies OrchestrationV2ConversationMessage;
  const base = {
    id: input.turnItemId,
    threadId: input.threadId,
    runId: null,
    nodeId: input.rootNodeId,
    providerThreadId: input.providerThreadId,
    providerTurnId: input.providerTurnId,
    nativeItemRef: input.nativeItemRef,
    parentItemId: null,
    ordinal: input.ordinal,
    status: "completed" as const,
    title: null,
    startedAt: input.now,
    completedAt: input.now,
    updatedAt: input.now,
    messageId: input.messageId,
    text: input.text,
  };
  const turnItem = (
    input.role === "user"
      ? {
          ...base,
          createdBy: "agent",
          creationSource: "provider",
          type: "user_message",
          ...(input.senderThreadId === undefined ? {} : { senderThreadId: input.senderThreadId }),
          ...(input.workflowScript === undefined ? {} : { workflowScript: input.workflowScript }),
          inputIntent: "turn_start",
          attachments: [],
        }
      : {
          ...base,
          type: "assistant_message",
          streaming: false,
        }
  ) satisfies OrchestrationV2TurnItem;
  return { message, turnItem };
}

/** A delegated result, led by a note when the provider reported running another model than requested. */
function withExecutedModelNote(
  result: string,
  requestedModel: string,
  executedModel: string | null | undefined,
): string {
  return executedModel == null || executedModel === requestedModel
    ? result
    : `Requested model ${requestedModel}; the provider reported running ${executedModel}.\n\n${result}`;
}

/** Run signal of the notice that carries a provider's stop reason on a completed run. */
export const PROVIDER_STOP_REASON_SIGNAL = "provider-stop-reason";

/** Turn item types `subagentResultForRun` reads; load at least these for its projection. */
export const SUBAGENT_RESULT_TURN_ITEM_TYPES = [
  "assistant_message",
  "error",
  "system_notice",
  "run_interrupt_result",
] as const satisfies ReadonlyArray<OrchestrationV2TurnItem["type"]>;

/** The item carrying a provider's stop reason for a run, which its delegated result ends with. */
export function subagentStopNotice<Item extends ResultTurnItem>(
  projection: { readonly turnItems: ReadonlyArray<Item> },
  run: OrchestrationV2Run,
) {
  // Codex ends a hook-stopped turn as completed or interrupted, depending on its version.
  const ids = [
    derive.runSignalTurnItem({ runId: run.id, signal: PROVIDER_STOP_REASON_SIGNAL }),
    derive.runSignalTurnItem({ runId: run.id, signal: "interrupt-result" }),
  ];
  return projection.turnItems.find(
    (item): item is Extract<Item, { readonly type: "system_notice" | "run_interrupt_result" }> =>
      ids.includes(item.id) &&
      (item.type === "system_notice" || item.type === "run_interrupt_result"),
  );
}

function withStopNotice(
  projection: Pick<ResultProjection, "turnItems">,
  run: OrchestrationV2Run,
  text: string,
): string {
  const notice = subagentStopNotice(projection, run);
  return notice === undefined ? text : `${text}\n\n${notice.message}`;
}

type MonitorNotice = Pick<OrchestrationV2ConversationMessage, "runId" | "notification">;

/** Runs that only acknowledge a monitor update are never a task's work. */
export function monitorUpdateRunIds(messages: ReadonlyArray<MonitorNotice>) {
  return new Set(
    messages
      .filter(
        (message) =>
          message.notification?.source.kind === "monitor" &&
          message.notification.outcome === "updated",
      )
      .map((message) => message.runId),
  );
}

/**
 * The same task's completed runs before `run`, latest first: where its report is when `run`
 * completed without saying anything. Ends at another task's run or at any other outcome.
 */
export function delegatedTaskReportRuns(
  projection: {
    readonly runs: ReadonlyArray<OrchestrationV2Run>;
    readonly messages: ReadonlyArray<MonitorNotice>;
  },
  run: OrchestrationV2Run,
): ReadonlyArray<OrchestrationV2Run> {
  if (run.status !== "completed") return [];
  const monitorRuns = monitorUpdateRunIds(projection.messages);
  const earlier = projection.runs
    .filter(
      (candidate) =>
        candidate.id !== run.id &&
        candidate.startedAt !== null &&
        candidate.status !== "rolled_back" &&
        !monitorRuns.has(candidate.id) &&
        runRanAfter(run, candidate),
    )
    .toSorted((a, b) => (runRanAfter(a, b) ? -1 : 1));
  const end = earlier.findIndex(
    (candidate) =>
      candidate.status !== "completed" || candidate.delegatedTaskId !== run.delegatedTaskId,
  );
  return end === -1 ? earlier : earlier.slice(0, end);
}

/**
 * `runs` scopes where a run that completed without saying anything finds its report, see
 * `delegatedTaskReportRuns`. The projection must hold the assistant records of every run given.
 */
export function subagentResultForRun(
  projection: ResultProjection & {
    readonly runs?: ReadonlyArray<OrchestrationV2Run>;
  },
  run: OrchestrationV2Run,
) {
  const result = resultOfRun(projection, run);
  if (
    run.status !== "completed" ||
    result.messageId !== null ||
    result.turnItemId !== null ||
    subagentStopNotice(projection, run) !== undefined
  )
    return result;
  for (const earlier of delegatedTaskReportRuns(
    { runs: projection.runs ?? [], messages: projection.messages },
    run,
  )) {
    const report = resultOfRun(projection, earlier);
    if (report.messageId !== null || report.turnItemId !== null) return report;
  }
  return result;
}

function resultOfRun(
  projection: ResultProjection,
  run: OrchestrationV2Run,
): {
  readonly text: string;
  readonly messageId: OrchestrationV2ConversationMessage["id"] | null;
  readonly turnItemId: OrchestrationV2TurnItem["id"] | null;
} {
  const turnItem =
    projection.turnItems
      .filter(
        (candidate): candidate is Extract<ResultTurnItem, { readonly type: "assistant_message" }> =>
          candidate.runId === run.id &&
          candidate.type === "assistant_message" &&
          candidate.text.trim().length > 0,
      )
      .toSorted((left, right) => right.ordinal - left.ordinal)[0] ?? null;
  const messages = projection.messages.filter(
    (candidate) =>
      candidate.runId === run.id &&
      candidate.role === "assistant" &&
      candidate.text.trim().length > 0,
  );
  // Prefer turn item order; providers can finalize messages with identical timestamps.
  const message =
    messages.find((candidate) => candidate.id === turnItem?.messageId) ??
    messages.toSorted(
      (left, right) =>
        DateTime.toEpochMillis(right.updatedAt) - DateTime.toEpochMillis(left.updatedAt) ||
        DateTime.toEpochMillis(right.createdAt) - DateTime.toEpochMillis(left.createdAt),
    )[0] ??
    null;
  const failure =
    run.status === "failed"
      ? projection.turnItems
          .filter((item) => item.runId === run.id && item.type === "error")
          .toSorted((left, right) => right.ordinal - left.ordinal)[0]
      : undefined;
  const reportBeforeFailure =
    failure !== undefined && turnItem !== null && turnItem.ordinal < failure.ordinal
      ? (message?.text ?? turnItem.text)
      : undefined;
  const report = message?.text ?? turnItem?.text;
  const text =
    (failure?.type === "error"
      ? reportBeforeFailure === undefined
        ? failure.failure.message
        : `${failure.failure.message}\n\nLast assistant message before the run failed:\n\n${reportBeforeFailure}`
      : undefined) ??
    withStopNotice(
      projection,
      run,
      report ??
        (run.status === "completed"
          ? "Child task completed without an assistant result."
          : `Child task ended with status ${run.status}.`),
    );
  const executedModel = latestProviderTurnForAttempt(
    projection.providerTurns,
    run.activeAttemptId,
  )?.model;
  return {
    text:
      executedModel === undefined
        ? text
        : withExecutedModelNote(text, run.modelSelection.model, executedModel),
    messageId: failure === undefined ? (message?.id ?? turnItem?.messageId ?? null) : null,
    turnItemId: failure?.id ?? turnItem?.id ?? null,
  };
}

export function subagentHoldsCompletion(
  task: Pick<OrchestrationV2ThreadProjection["subagents"][number], "status" | "completionDelivery">,
): boolean {
  return (
    isOrchestrationV2WorkActive(task.status) ||
    // Publishing a child's result precedes scheduling its parent's wake.
    // The parent still owes that follow-up even between those transactions.
    (task.status !== "idle" &&
      (task.completionDelivery?.state === "pending" ||
        task.completionDelivery?.state === "claimed"))
  );
}

export function delegatedTaskProgress(projection: {
  readonly runs: OrchestrationV2ThreadProjection["runs"];
  readonly messages: ReadonlyArray<
    Pick<OrchestrationV2ConversationMessage, "runId" | "notification" | "createdBy">
  >;
  readonly subagents: ReadonlyArray<
    Pick<OrchestrationV2ThreadProjection["subagents"][number], "status" | "completionDelivery">
  >;
  readonly providerThreads: ReadonlyArray<
    Pick<OrchestrationV2ThreadProjection["providerThreads"][number], "pendingBackgroundTasks">
  >;
}) {
  const terminal = (status: string) =>
    ["completed", "failed", "cancelled", "interrupted", "rolled_back"].includes(status);
  const monitorRuns = monitorUpdateRunIds(projection.messages);
  const workRuns = projection.runs.filter(
    (run) => !monitorRuns.has(run.id) && run.status !== "rolled_back",
  );
  const held = (run: OrchestrationV2Run) => run.status === "queued" && run.queueHeld === true;
  const active = workRuns.some((run) => !terminal(run.status) && !held(run));
  // Held wakes wait on nobody, but a held message the user wrote is the child's next work.
  const userRunIds = new Set(
    projection.messages.flatMap((message) =>
      message.createdBy === "user" && message.notification === undefined && message.runId !== null
        ? [message.runId]
        : [],
    ),
  );
  const awaitsUserRun = workRuns.some((run) => held(run) && userRunIds.has(run.id));
  const children =
    projection.subagents.some(subagentHoldsCompletion) ||
    projection.providerThreads.some((thread) =>
      backgroundWorkHoldsCompletion(thread.pendingBackgroundTasks ?? []),
    );
  const resultRun = workRuns
    .filter((run) => terminal(run.status) && (run.startedAt !== null || run.ordinal === 1))
    .toSorted((a, b) => (runRanAfter(a, b) ? -1 : runRanAfter(b, a) ? 1 : 0))[0];
  return {
    state:
      active || awaitsUserRun || resultRun === undefined
        ? ("working" as const)
        : children
          ? ("waiting_for_children" as const)
          : ("result_available" as const),
    resultRun,
    /** Working only because of a held message the user wrote, which a cancel does not wait for. */
    onlyAwaitsUserRun: awaitsUserRun && !active && resultRun !== undefined,
  };
}

function writtenIds(
  emitted: ReadonlyArray<WrittenEvent>,
  type: "subagent.updated" | "node.updated" | "turn-item.updated" | "provider-turn.updated",
): ReadonlySet<string> {
  return new Set(
    emitted.flatMap((event) =>
      event.type === type &&
      typeof event.payload === "object" &&
      event.payload !== null &&
      "id" in event.payload &&
      typeof event.payload.id === "string"
        ? [event.payload.id]
        : [],
    ),
  );
}

export const endOrphanedNativeSubagent = Effect.fn("subagentProjection.endOrphanedNativeSubagent")(
  function* <
    E,
    Task extends CleanupSubagent = OrchestrationV2Subagent,
    Item extends CleanupTurnItem = OrchestrationV2TurnItem,
  >(input: {
    readonly projection: {
      readonly nodes: OrchestrationV2ThreadProjection["nodes"];
      readonly subagents: ReadonlyArray<Task>;
      readonly turnItems: ReadonlyArray<Item>;
    };
    readonly subagentId: NodeId;
    readonly status: "completed" | "failed" | "interrupted" | "cancelled";
    readonly completedAt?: DateTime.Utc;
    readonly result?: string | null;
    readonly now: DateTime.Utc;
    readonly emitted: ReadonlyArray<WrittenEvent>;
    readonly allocateEventId: () => Effect.Effect<EventId, E>;
  }) {
    const { now, status, subagentId, completedAt = now } = input;
    const subagent = input.projection.subagents.find((entry) => entry.id === subagentId);
    if (subagent?.origin !== "provider_native") return [];
    const node = input.projection.nodes.find((entry) => entry.id === subagentId);
    const item = input.projection.turnItems.find(
      (entry): entry is Extract<Item, { readonly type: "subagent" }> =>
        entry.type === "subagent" && entry.subagentId === subagentId,
    );
    const scope = {
      threadId: subagent.threadId,
      ...(subagent.runId === null ? {} : { runId: subagent.runId }),
      nodeId: subagentId,
      providerInstanceId: subagent.providerInstanceId,
      occurredAt: now,
    };
    const events: Array<
      | ProjectionEvent<
          "subagent.updated",
          ReplaceFields<Task, FinishedWork & { readonly result: string | null }>
        >
      | ProjectionEvent<"node.updated", OrchestrationV2ExecutionNode>
      | ProjectionEvent<
          "turn-item.updated",
          ReplaceFields<
            Extract<Item, { readonly type: "subagent" }>,
            FinishedWork & { readonly result: string | null }
          >
        >
    > = [];
    if (
      isOrchestrationV2WorkActive(subagent.status) &&
      !writtenIds(input.emitted, "subagent.updated").has(subagentId)
    ) {
      events.push({
        ...scope,
        id: yield* input.allocateEventId(),
        type: "subagent.updated",
        driver: subagent.driver,
        payload: finishWorkRecord(subagent, { status, completedAt, updatedAt: now }, input.result),
      });
    }
    if (
      node !== undefined &&
      isOrchestrationV2WorkActive(node.status) &&
      !writtenIds(input.emitted, "node.updated").has(subagentId)
    ) {
      events.push({
        ...scope,
        id: yield* input.allocateEventId(),
        type: "node.updated",
        payload: { ...node, status, completedAt },
      });
    }
    if (
      item !== undefined &&
      isOrchestrationV2WorkActive(item.status) &&
      !writtenIds(input.emitted, "turn-item.updated").has(item.id)
    ) {
      events.push({
        ...scope,
        id: yield* input.allocateEventId(),
        type: "turn-item.updated",
        payload: finishWorkRecord(item, { status, completedAt, updatedAt: now }, input.result),
      });
    }
    return events;
  },
);

export const endRunlessRootTurns = Effect.fn("subagentProjection.endRunlessRootTurns")(function* <
  E,
  Item extends CleanupTurnItem = OrchestrationV2TurnItem,
>(input: {
  readonly threadId: ThreadId;
  readonly providerInstanceId: ProviderInstanceId;
  readonly projection: Pick<OrchestrationV2ThreadProjection, "nodes" | "providerTurns"> & {
    readonly turnItems: ReadonlyArray<Item>;
  };
  readonly status: "completed" | "failed" | "interrupted" | "cancelled";
  readonly completedAt?: DateTime.Utc;
  readonly now: DateTime.Utc;
  readonly emitted: ReadonlyArray<WrittenEvent>;
  readonly allocateEventId: () => Effect.Effect<EventId, E>;
}) {
  const { now, status, completedAt = now } = input;
  const endedNodeIds = writtenIds(input.emitted, "node.updated");
  const endedItemIds = writtenIds(input.emitted, "turn-item.updated");
  const endedProviderTurnIds = writtenIds(input.emitted, "provider-turn.updated");
  const scope = {
    threadId: input.threadId,
    providerInstanceId: input.providerInstanceId,
    occurredAt: now,
  };
  const events: Array<
    | ProjectionEvent<"node.updated", OrchestrationV2ExecutionNode>
    | ProjectionEvent<"turn-item.updated", ReplaceFields<Item, FinishedWork>>
    | Extract<OrchestrationV2DomainEvent, { readonly type: "provider-turn.updated" }>
  > = [];
  for (const node of input.projection.nodes) {
    if (
      node.kind !== "root_turn" ||
      node.runId !== null ||
      !isOrchestrationV2WorkActive(node.status)
    ) {
      continue;
    }
    if (!endedNodeIds.has(node.id)) {
      events.push({
        ...scope,
        id: yield* input.allocateEventId(),
        type: "node.updated",
        nodeId: node.id,
        payload: { ...node, status, completedAt },
      });
    }
    for (const item of input.projection.turnItems) {
      if (
        item.nodeId !== node.id ||
        item.runId !== null ||
        !isOrchestrationV2WorkActive(item.status) ||
        endedItemIds.has(item.id)
      ) {
        continue;
      }
      events.push({
        ...scope,
        id: yield* input.allocateEventId(),
        type: "turn-item.updated",
        nodeId: node.id,
        payload: {
          ...replaceFields(item, {
            status:
              status === "completed" &&
              (item.type === "command_execution" || item.type === "dynamic_tool")
                ? ("failed" as const)
                : status,
            completedAt,
            updatedAt: now,
          }),
          ...(item.type === "reasoning" || item.type === "assistant_message"
            ? { streaming: false }
            : {}),
        },
      });
    }
    for (const providerTurn of input.projection.providerTurns) {
      if (
        providerTurn.nodeId !== node.id ||
        providerTurn.runAttemptId !== null ||
        !isOrchestrationV2WorkActive(providerTurn.status) ||
        endedProviderTurnIds.has(providerTurn.id)
      ) {
        continue;
      }
      events.push({
        ...scope,
        id: yield* input.allocateEventId(),
        type: "provider-turn.updated",
        nodeId: node.id,
        payload: { ...providerTurn, status, completedAt },
      });
    }
  }
  return events;
});
