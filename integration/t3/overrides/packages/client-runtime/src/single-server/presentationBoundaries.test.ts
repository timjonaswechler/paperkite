import * as P from "@t3tools/contracts/single-server";
import * as DateTime from "effect/DateTime";
import { describe, expect, it } from "vite-plus/test";
import { deriveThreadQueueWorkflowState } from "./state/thread-workflows.ts";
import {
  deriveThreadRelationshipGraph,
  immediateThreadRelationships,
  orderWebThreadLineageRows,
} from "./state/thread-relationships.ts";
import { turnItemIsWorkspacePreparation } from "./state/turn-item-presentation.ts";
import { matchComposerThreadItems, type ComposerThreadCandidate } from "./composerThreadItems.ts";
import {
  turnItemHasDetail,
  turnItemNeedsDetailFetch,
  turnItemDetailRevision,
} from "./work-log/item-detail.ts";
import {
  toolItemForDisplay,
  workEntryDisplayIndicatesToolFailure,
  type WorkLogPresentationEntry,
} from "./work-log/presentation.ts";
import {
  buildWorkflowFeed,
  buildWorkflowTimeline,
  groupWorkflowRuns,
  workflowFlowFocus,
} from "./workflows.ts";
const at = DateTime.makeUnsafe("2026-10-01T00:00:00.000Z");
const id = P.ThreadId.make("raw:thread");
const provider = P.ProviderInstanceId.make("provider");
const context: P.OrchestrationMessageContext = {
  version: 1,
  records: [
    {
      version: 1,
      kind: "thread",
      contextId: P.ComposerContextId.make("context-1"),
      label: "Related",
      title: "Related",
      threadId: P.ThreadId.make("related"),
    },
  ],
  guest: {
    guestMessageId: P.GuestMessageId.make("guest-message"),
    name: "Guest",
    text: "Guest words",
    shareId: P.GuestShareId.make("share"),
  },
};
const thread: P.OrchestrationV2AppThread = {
  id,
  projectId: P.ProjectId.make("project"),
  title: "Thread",
  providerInstanceId: provider,
  modelSelection: { instanceId: provider, model: "model" },
  runtimeMode: "full-access",
  interactionMode: "default",
  branch: null,
  worktreePath: null,
  activeProviderThreadId: null,
  lineage: { rootThreadId: id, parentThreadId: null, relationshipToParent: null },
  forkedFrom: null,
  createdBy: "user",
  creationSource: "web",
  createdAt: at,
  updatedAt: at,
  archivedAt: null,
  settledOverride: null,
  settledAt: null,
  lastVisitedAt: null,
  deletedAt: null,
};
const base: P.OrchestrationV2ThreadProjection = {
  thread,
  runs: [],
  attempts: [],
  nodes: [],
  subagents: [],
  providerSessions: [],
  providerThreads: [],
  providerTurns: [],
  runtimeRequests: [],
  messages: [],
  plans: [],
  turnItems: [],
  checkpointScopes: [],
  checkpoints: [],
  contextHandoffs: [],
  contextTransfers: [],
  visibleTurnItems: [],
  updatedAt: at,
};
const itemFields = {
  id: P.TurnItemId.make("item"),
  threadId: id,
  runId: null,
  nodeId: null,
  providerThreadId: null,
  providerTurnId: null,
  nativeItemRef: null,
  parentItemId: null,
  ordinal: 1,
  status: "completed",
  title: null,
  startedAt: at,
  completedAt: at,
  updatedAt: at,
} satisfies Omit<
  Extract<P.OrchestrationV2TurnItem, { type: "user_message" }>,
  "type" | "createdBy" | "creationSource" | "messageId" | "inputIntent" | "text" | "attachments"
>;
const userItem: Extract<P.OrchestrationV2TurnItem, { type: "user_message" }> = {
  ...itemFields,
  type: "user_message",
  status: "completed",
  createdBy: "user",
  creationSource: "web",
  messageId: P.MessageId.make("message"),
  inputIntent: "turn_start",
  text: "Attributed words",
  attachments: [],
  context,
};
function run(number: number): P.OrchestrationV2Run {
  return {
    id: P.RunId.make("run-" + number),
    threadId: id,
    ordinal: number,
    providerInstanceId: provider,
    modelSelection: thread.modelSelection,
    providerThreadId: null,
    userMessageId: P.MessageId.make("message"),
    rootNodeId: null,
    activeAttemptId: null,
    status: "queued",
    requestedAt: at,
    startedAt: null,
    completedAt: null,
    checkpointId: null,
    contextHandoffId: null,
  };
}
describe("product presentation DTO boundaries", () => {
  it("keeps opaque product context and credential provenance typed through display and queue", () => {
    const displayed: P.OrchestrationV2TurnItem = toolItemForDisplay(userItem);
    expect(displayed).toBe(userItem);
    expect(displayed.context?.records[0]).toBe(context.records[0]);
    expect(turnItemIsWorkspacePreparation(userItem)).toBe(false);
    expect(turnItemNeedsDetailFetch(userItem)).toBe(false);
    expect(turnItemHasDetail(userItem)).toBe(false);
    expect(turnItemDetailRevision(userItem)).toBe("2026-10-01T00:00:00.000Z");
    const message: P.OrchestrationV2ConversationMessage = {
      id: P.MessageId.make("message"),
      threadId: id,
      runId: null,
      nodeId: null,
      role: "user",
      text: "Attributed words",
      context,
      attachments: [],
      streaming: false,
      createdAt: at,
      updatedAt: at,
      createdBy: "user",
      creationSource: "web",
    };
    const projection: P.OrchestrationV2ThreadProjection = {
      ...base,
      runs: [{ ...run(2), queuePosition: 1, queueHeld: true }, run(1)],
      messages: [message],
    };
    const queue = deriveThreadQueueWorkflowState(projection);
    expect(queue.queuedRuns.map((row) => row.run.ordinal)).toEqual([1, 2]);
    expect(queue.isHeld).toBe(true);
    expect(queue.queuedRuns[0]?.text).toBe("Guest words");
    expect(queue.queuedRuns[0]?.context).toBe(context);
    expect(queue.queuedRuns[0]?.message).toBe(message);
    expect(queue.queuedRuns[0]?.context?.guest?.shareId).toBe("share");
  });
  it("strips large output without losing metadata, and preserves authoritative exit codes", () => {
    const command: Extract<P.OrchestrationV2TurnItem, { type: "command_execution" }> = {
      ...itemFields,
      status: "completed",
      type: "command_execution",
      input: "echo example",
      output: "Exit code: 99",
      exitCode: 0,
    };
    const display = toolItemForDisplay(command);
    expect(display).not.toHaveProperty("output");
    expect(display.threadId).toBe(id);
    const entry: WorkLogPresentationEntry = {
      id: "work",
      createdAt: "2026-10-01",
      label: "Ran command",
      tone: "tool",
      itemType: "command_execution",
      structuredPayload: command,
    };
    expect(workEntryDisplayIndicatesToolFailure(entry)).toBe(false);
  });
  it("preserves authoritative shell objects and parent-first ordering without Native DTO casts", () => {
    const shell: P.OrchestrationV2ThreadShell = {
      ...thread,
      latestRunId: null,
      activeRunId: null,
      status: "idle",
      pendingRuntimeRequest: null,
      latestVisibleMessage: null,
      latestUserMessageAt: null,
      hasActionableProposedPlan: false,
      itemCount: 0,
      visibleItemCount: 0,
    };
    const child: P.OrchestrationV2ThreadShell = {
      ...shell,
      id: P.ThreadId.make("child"),
      lineage: { rootThreadId: id, parentThreadId: id, relationshipToParent: "fork" },
    };
    const graph = deriveThreadRelationshipGraph({ threads: [child, shell], projection: null });
    expect(graph.nodes.get(id)?.thread).toBe(shell);
    const rows = immediateThreadRelationships(graph, child.id);
    expect(
      orderWebThreadLineageRows({
        graph,
        rows,
        currentThreadId: child.id,
        mergeTargetThreadId: null,
      }).map((row) => row.threadId),
    ).toEqual([id]);
  });
  it("ranks only listed threads and the owner's used side chat, emitting raw reference records", () => {
    const candidate = (threadId: string, title: string): ComposerThreadCandidate => ({
      id: P.ThreadId.make(threadId),
      title,
      createdAt: "2026-10-01",
      updatedAt: "2026-10-01",
      archivedAt: null,
      latestUserMessageAt: null,
      opens: null,
      lineage: { rootThreadId: id, parentThreadId: null, relationshipToParent: null },
    });
    const own: ComposerThreadCandidate = {
      ...candidate("side", "Model picker"),
      latestUserMessageAt: "2026-10-22T00:00:00.000Z",
      lineage: {
        rootThreadId: id,
        parentThreadId: id,
        relationshipToParent: "fork",
        sideChat: true,
      },
    };
    const unused = { ...own, id: P.ThreadId.make("unused"), latestUserMessageAt: null };
    const result = matchComposerThreadItems({
      shells: [candidate("word", "Model picker"), own, unused],
      excludeThreadId: id,
      query: "model",
      now: Date.parse("2026-10-23"),
    });
    expect(result.map((item) => item.thread)).toEqual([{ threadId: "side" }, { threadId: "word" }]);
    expect(result[1]?.id).toBe("thread:word");
    expect(result[0]?.description).toBe("Side chat");
  });
  it("shares feed overlap/group/question algorithms while step and question links remain ID-free", () => {
    const workflow: P.WorkflowRun = {
      runId: "workflow",
      workflow: "review",
      version: 1,
      title: "Review",
      status: "running",
      detail: null,
      result: null,
      pauses: 0,
      retired: false,
      resumesAt: null,
      parentRunId: null,
      parentStep: null,
      startedAt: "2026-10-01T00:00:00Z",
      updatedAt: "2026-10-01T00:00:00Z",
      endedAt: null,
    };
    const step = (name: string, startedAt: string): P.WorkflowStep => ({
      name,
      kind: "agent",
      status: "running",
      attempts: 1,
      detail: null,
      threadId: name,
      result: null,
      said: null,
      startedAt,
      endedAt: null,
    });
    const question: P.WorkflowQuestion = {
      runId: "workflow",
      name: "ask",
      request: { title: "Pick", choices: ["yes", "no"] },
      askedAt: "2026-10-01T00:00:03Z",
      thread: { threadId: id },
    };
    const groups = groupWorkflowRuns([], [workflow], [question]);
    expect(groups.needsYou[0]?.questions[0]).toBe(question);
    expect(groups.needsYou[0]?.questions[0]?.thread).toEqual({ threadId: id });
    const timeline = buildWorkflowTimeline({
      run: workflow,
      steps: [step("a", "2026-10-01T00:00:01Z"), step("b", "2026-10-01T00:00:02Z")],
      children: [],
      nowMs: Date.parse("2026-10-01T00:00:05Z"),
    });
    const feed = buildWorkflowFeed(timeline);
    expect(feed.map((row) => row.kind)).toEqual(["together"]);
    if (feed[0]?.kind !== "together") throw new Error("Expected overlapping agent steps");
    expect(feed[0].beats.map((beat) => beat.thread)).toEqual([
      { threadId: "a" },
      { threadId: "b" },
    ]);
    expect(
      workflowFlowFocus({ rows: feed, status: "running", ended: false, questions: ["ask"] }),
    ).toBe("question:ask");
  });
});
