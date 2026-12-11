import { assert, describe, it } from "@effect/vitest";
import * as Native from "@t3tools/contracts";
import * as Product from "@t3tools/contracts/single-server";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as Schema from "effect/Schema";
import { handoffCoverage, historicalMessage, historyCost, selectHistory } from "./handoffBudget.ts";
import { notificationTurnItem } from "./notification.ts";
import { derive } from "./IdAllocator.ts";
import * as NativeAdapter from "./ProviderAdapter.ts";
import * as ProductAdapter from "./single-server/ProviderAdapter.ts";
import {
  endOrphanedNativeSubagent,
  endRunlessRootTurns,
  makeSubagentChildThread,
  makeSubagentConversationArtifacts,
  subagentResultForRun,
  subagentStopNotice,
} from "./subagentProjection.ts";

const decodeProductOrchestrationV2AppThread = Schema.decodeUnknownSync(
  Product.OrchestrationV2AppThread,
);
const decodeProductOrchestrationMessageContext = Schema.decodeUnknownSync(
  Product.OrchestrationMessageContext,
);
const decodeProductOrchestrationV2TurnItem = Schema.decodeUnknownSync(
  Product.OrchestrationV2TurnItem,
);
const decodeNativeOrchestrationV2Run = Schema.decodeUnknownSync(Native.OrchestrationV2Run);
const decodeNativeOrchestrationV2ExecutionNode = Schema.decodeUnknownSync(
  Native.OrchestrationV2ExecutionNode,
);
const decodeProductOrchestrationV2Subagent = Schema.decodeUnknownSync(
  Product.OrchestrationV2Subagent,
);
const decodeProductAdapterProviderAdapterV2Event = Schema.decodeUnknownSync(
  ProductAdapter.ProviderAdapterV2Event,
);
const decodeNativeAdapterProviderAdapterV2Event = Schema.decodeUnknownSync(
  NativeAdapter.ProviderAdapterV2Event,
);
const decodeNativeOrchestrationV2AppThread = Schema.decodeUnknownSync(
  Native.OrchestrationV2AppThread,
);
const decodeNativeOrchestrationV2ProviderThread = Schema.decodeUnknownSync(
  Native.OrchestrationV2ProviderThread,
);
const decodeNativeOrchestrationV2TurnItem = Schema.decodeUnknownSync(
  Native.OrchestrationV2TurnItem,
);
const decodeProductOrchestrationV2ConversationMessage = Schema.decodeUnknownSync(
  Product.OrchestrationV2ConversationMessage,
);

const now = DateTime.makeUnsafe("2026-06-01T12:00:00.000Z");
const threadId = Native.ThreadId.make("parent");
const rootNodeId = Native.NodeId.make("root");
const runId = Native.RunId.make("run-2");
const selection = { instanceId: Native.ProviderInstanceId.make("codex"), model: "test-model" };
const parent = () =>
  decodeProductOrchestrationV2AppThread({
    id: threadId,
    projectId: "folder-1",
    title: "Parent",
    createdBy: "user",
    creationSource: "web",
    providerInstanceId: "codex",
    modelSelection: selection,
    runtimeMode: "full-access",
    interactionMode: "default",
    branch: null,
    worktreePath: null,
    activeProviderThreadId: null,
    lineage: { parentThreadId: null, relationshipToParent: null, rootThreadId: threadId },
    forkedFrom: null,
    createdAt: now,
    updatedAt: now,
    archivedAt: null,
    deletedAt: null,
    delegatedFrom: { threadId: "delegating-parent", title: "Caller" },
    workflowRun: { runId: "workflow-run", workflow: "check", step: "agent" },
    linkOrigin: { sessionId: "test-credential", label: "Agent", access: "read-only" },
  });
const context = () =>
  decodeProductOrchestrationMessageContext({
    version: 1,
    records: [
      {
        version: 1,
        kind: "thread",
        contextId: "thread-context",
        label: "Other",
        title: "Other",
        threadId: "other-thread",
      },
    ],
  });
const item = (type: string, extra: object = {}) =>
  decodeProductOrchestrationV2TurnItem({
    id: `item-${type}`,
    type,
    threadId,
    runId,
    nodeId: rootNodeId,
    providerThreadId: null,
    providerTurnId: null,
    nativeItemRef: null,
    parentItemId: null,
    ordinal: 2,
    status: "running",
    title: null,
    startedAt: now,
    completedAt: null,
    updatedAt: now,
    ...extra,
  });
const userItem = () =>
  item("user_message", {
    messageId: "message-user",
    inputIntent: "turn_start",
    text: "Review this",
    attachments: [],
    createdBy: "agent",
    creationSource: "server",
    senderThreadId: "sender",
    context: context(),
  });
const run = () =>
  decodeNativeOrchestrationV2Run({
    id: runId,
    threadId,
    ordinal: 2,
    providerInstanceId: "codex",
    modelSelection: selection,
    providerThreadId: null,
    userMessageId: "message-user",
    rootNodeId,
    activeAttemptId: null,
    status: "completed",
    requestedAt: now,
    startedAt: now,
    completedAt: now,
    checkpointId: null,
    contextHandoffId: null,
  });
const node = (id = rootNodeId) =>
  decodeNativeOrchestrationV2ExecutionNode({
    id,
    threadId,
    runId: null,
    parentNodeId: null,
    rootNodeId: id,
    kind: "root_turn",
    status: "running",
    countsForRun: true,
    providerThreadId: null,
    providerTurnId: null,
    nativeItemRef: null,
    runtimeRequestId: null,
    checkpointScopeId: null,
    startedAt: now,
    completedAt: null,
  });
const task = () =>
  decodeProductOrchestrationV2Subagent({
    id: "native-task",
    threadId,
    runId: null,
    parentNodeId: rootNodeId,
    origin: "provider_native",
    createdBy: "agent",
    driver: "codex",
    providerInstanceId: "codex",
    providerThreadId: null,
    childThreadId: "child",
    nativeTaskRef: null,
    prompt: "Task",
    title: "Task",
    model: "test-model",
    status: "running",
    result: null,
    startedAt: now,
    completedAt: null,
    updatedAt: now,
  });

// These assignments exercise both protocol contracts; the test runtime performs no provider calls.
const productEvents = (events: ReadonlyArray<Product.OrchestrationV2DomainEvent>) => events;
const nativeEvents = (events: ReadonlyArray<Native.OrchestrationV2DomainEvent>) => events;

describe("provider protocol boundaries", () => {
  it("builds distinct native and product event schemas without weakening either DTO", () => {
    const local = { type: "app_thread.created", driver: "codex", appThread: parent() };
    const event = decodeProductAdapterProviderAdapterV2Event(local);
    assert.equal(event.type, "app_thread.created");
    if (event.type !== "app_thread.created") throw new Error("wrong event");
    assert.deepEqual(event.appThread.workflowRun, {
      runId: "workflow-run",
      workflow: "check",
      step: "agent",
    });
    assert.deepEqual(event.appThread.linkOrigin, {
      sessionId: "test-credential",
      label: "Agent",
      access: "read-only",
    });
    assert.throws(() => decodeNativeAdapterProviderAdapterV2Event(local));
    const nativeThread = decodeNativeOrchestrationV2AppThread({
      ...parent(),
      delegatedFrom: { ...parent().delegatedFrom, environmentId: "sdk-server" },
      workflowRun: { ...parent().workflowRun, environmentId: "sdk-server" },
    });
    assert.equal(
      decodeNativeAdapterProviderAdapterV2Event({
        ...local,
        appThread: nativeThread,
      }).type,
      "app_thread.created",
    );
    const malformed = { ...local, appThread: { id: threadId } };
    assert.throws(() => decodeProductAdapterProviderAdapterV2Event(malformed));
    assert.throws(() => decodeNativeAdapterProviderAdapterV2Event(malformed));
    const messageEvent = decodeProductAdapterProviderAdapterV2Event({
      type: "message.updated",
      driver: "codex",
      message: {
        createdBy: "agent",
        creationSource: "provider",
        id: "context-message",
        threadId,
        runId,
        nodeId: rootNodeId,
        role: "assistant",
        text: "Reply",
        context: context(),
        attachments: [],
        streaming: false,
        createdAt: now,
        updatedAt: now,
      },
    });
    if (messageEvent.type !== "message.updated") throw new Error("wrong message event");
    assert.equal(messageEvent.message.context?.records.length, 1);
    assert.deepInclude(messageEvent.message.context?.records[0], {
      kind: "thread",
      threadId: Native.ThreadId.make("other-thread"),
    });
  });

  it("keeps real resume behavior and protocol-typed input without copying opaque metadata", () => {
    const providerThread = decodeNativeOrchestrationV2ProviderThread({
      id: "provider-thread",
      driver: "codex",
      providerInstanceId: "codex",
      providerSessionId: null,
      appThreadId: threadId,
      ownerNodeId: null,
      nativeThreadRef: null,
      nativeConversationHeadRef: null,
      status: "idle",
      firstRunOrdinal: null,
      lastRunOrdinal: null,
      handoffIds: [],
      forkedFrom: null,
      createdAt: now,
      updatedAt: now,
    });
    const appThread = parent();
    const input: ProductAdapter.ProviderAdapterV2ResumeTurnInput = {
      appThread,
      threadId,
      runId,
      runOrdinal: 2,
      providerTurnOrdinal: 2,
      attemptId: Native.RunAttemptId.make("attempt"),
      rootNodeId,
      providerThread,
      messageId: Native.MessageId.make("resume-message"),
      modelSelection: selection,
      runtimePolicy: { runtimeMode: "full-access", interactionMode: "default", cwd: null },
    };
    const resumed = ProductAdapter.resumeTurnInput(input);
    assert.equal(resumed.appThread, appThread);
    assert.equal(resumed.resume, true);
    assert.deepEqual(resumed.message, {
      messageId: Native.MessageId.make("resume-message"),
      text: "",
      attachments: [],
      createdBy: "user",
      creationSource: "server",
    });
    const nativeInput: NativeAdapter.ProviderAdapterV2ResumeTurnInput = {
      ...input,
      appThread: decodeNativeOrchestrationV2AppThread({
        ...appThread,
        delegatedFrom: undefined,
        workflowRun: undefined,
      }),
    };
    assert.equal(NativeAdapter.resumeTurnInput(nativeInput).appThread, nativeInput.appThread);
  });

  it("inherits caller-owned metadata and credential provenance while resetting a child", () => {
    const parentThread = { ...parent(), protocolNotes: { opaque: ["unparsed"] } };
    const child: Product.OrchestrationV2AppThread & { protocolNotes: object } =
      makeSubagentChildThread({
        parentThread,
        childThreadId: Native.ThreadId.make("child"),
        parentNodeId: rootNodeId,
        activeProviderThreadId: null,
        providerInstanceId: selection.instanceId,
        modelSelection: selection,
        title: "Child",
        now,
        createdBy: "agent",
        creationSource: "provider",
      });
    assert.equal(child.protocolNotes, parentThread.protocolNotes);
    assert.equal(child.workflowRun, parentThread.workflowRun);
    assert.equal(child.linkOrigin, parentThread.linkOrigin);
    assert.equal(child.delegatedFrom, undefined);
    assert.deepEqual(child.lineage, {
      parentThreadId: threadId,
      relationshipToParent: "subagent",
      rootThreadId: threadId,
    });
    assert.equal(child.guestShare, null);
    const nativeParent = decodeNativeOrchestrationV2AppThread({
      ...parent(),
      delegatedFrom: undefined,
      workflowRun: { ...parent().workflowRun, environmentId: "sdk-server" },
    });
    const nativeChild: Native.OrchestrationV2AppThread = makeSubagentChildThread({
      parentThread: nativeParent,
      childThreadId: child.id,
      parentNodeId: rootNodeId,
      activeProviderThreadId: null,
      providerInstanceId: selection.instanceId,
      modelSelection: selection,
      title: "Native child",
      now,
      createdBy: "agent",
      creationSource: "provider",
    });
    assert.equal(nativeChild.workflowRun?.environmentId, "sdk-server");
    const artifacts = makeSubagentConversationArtifacts({
      messageId: Native.MessageId.make("child-message"),
      turnItemId: Native.TurnItemId.make("child-item"),
      threadId: child.id,
      rootNodeId,
      providerThreadId: null,
      providerTurnId: null,
      nativeItemRef: null,
      role: "user",
      text: "Child work",
      ordinal: 1,
      now,
    });
    const message: Product.OrchestrationV2ConversationMessage = artifacts.message;
    const turnItem: Product.OrchestrationV2TurnItem = artifacts.turnItem;
    assert.equal(message.text, "Child work");
    assert.equal(turnItem.type, "user_message");
  });

  it("retains context and work metadata when turning a local wake into a notification", () => {
    const source = userItem();
    const notification = {
      source: { kind: "monitor" as const },
      outcome: "updated" as const,
      summary: "More output",
    };
    const result: Product.OrchestrationV2TurnItem = notificationTurnItem(
      source,
      { notification },
      [],
    );
    assert.equal(result.type, "notification");
    assert.deepInclude(result, {
      summary: "More output",
      id: source.id,
      senderThreadId: Native.ThreadId.make("sender"),
    });
    assert.equal(
      "context" in result ? result.context : undefined,
      source.type === "user_message" ? source.context : undefined,
    );
    assert.equal(notificationTurnItem(source, {}, []), source);
    assert.match(historicalMessage(source)?.text ?? "", /agent in T3 thread "sender"/);
    const nativeUser = decodeNativeOrchestrationV2TurnItem({
      ...source,
      context: undefined,
      linkedSender: { environmentId: "sdk-server", threadId: "linked-sender", title: "Linked" },
    });
    assert.match(historicalMessage(nativeUser)?.text ?? "", /on linked environment "sdk-server"/);
    assert.match(
      handoffCoverage({ threadId, coveredRunOrdinals: { from: 1, to: 2 }, items: [source] }),
      /item-user_message through item-user_message/,
    );
    const history = [historicalMessage(source)].filter((entry) => entry !== null);
    const selected = selectHistory({ messages: history, coverage: "Scoped context", budget: 4096 });
    assert.deepEqual(selected.messages, history);
    assert.isAtMost(historyCost(selected.messages, selected.context), 4096);
  });

  it("keeps result ordering and original stop-notice records for ID-free transcripts", () => {
    const reply = item("assistant_message", {
      messageId: "reply",
      text: "Final report",
      streaming: false,
    });
    const projection = {
      messages: [
        decodeProductOrchestrationV2ConversationMessage({
          createdBy: "agent",
          creationSource: "provider",
          id: "reply",
          threadId,
          runId,
          nodeId: rootNodeId,
          role: "assistant",
          text: "Final report",
          context: context(),
          attachments: [],
          streaming: false,
          createdAt: now,
          updatedAt: now,
        }),
      ],
      turnItems: [reply],
      providerTurns: [],
    };
    assert.deepEqual(subagentResultForRun(projection, run()), {
      text: "Final report",
      messageId: Native.MessageId.make("reply"),
      turnItemId: reply.id,
    });
    const nativeProjection: Parameters<typeof subagentResultForRun>[0] = {
      ...projection,
      messages: [],
    };
    assert.equal(subagentResultForRun(nativeProjection, run()).text, "Final report");
    const notice = item("system_notice", {
      id: derive.runSignalTurnItem({ runId, signal: "provider-stop-reason" }),
      message: "Stopped by hook",
    });
    assert.equal(subagentStopNotice({ turnItems: [notice] }, run()), notice);
  });

  it.effect(
    "settles orphaned native work and preserves product payloads without duplicating emitted records",
    () =>
      Effect.gen(function* () {
        const subagent = task();
        const subagentItem = item("subagent", {
          subagentId: subagent.id,
          origin: "provider_native",
          driver: "codex",
          providerInstanceId: "codex",
          childThreadId: "child",
          prompt: "Task",
          result: null,
          runId: null,
          nodeId: subagent.id,
        });
        let allocated = 0;
        const allocateEventId = () =>
          Effect.sync(() => Native.EventId.make(`event-${++allocated}`));
        const events = productEvents(
          yield* endOrphanedNativeSubagent({
            projection: {
              nodes: [node(subagent.id)],
              subagents: [subagent],
              turnItems: [subagentItem],
            },
            subagentId: subagent.id,
            status: "interrupted",
            result: "Process ended",
            now,
            emitted: [],
            allocateEventId,
          }),
        );
        assert.deepEqual(
          events.map((event) => event.type),
          ["subagent.updated", "node.updated", "turn-item.updated"],
        );
        assert.equal(allocated, 3);
        assert.equal(
          events[0]?.type === "subagent.updated" ? events[0].payload.result : undefined,
          "Process ended",
        );
        assert.deepEqual(
          yield* endOrphanedNativeSubagent({
            projection: {
              nodes: [node(subagent.id)],
              subagents: [subagent],
              turnItems: [subagentItem],
            },
            subagentId: subagent.id,
            status: "interrupted",
            now,
            emitted: events,
            allocateEventId,
          }),
          [],
        );
        const assistant = item("assistant_message", {
          messageId: "live-reply",
          text: "Partial",
          streaming: true,
          runId: null,
        });
        const command = item("command_execution", {
          input: "test-command",
          output: "Partial",
          runId: null,
        });
        const rootEvents = productEvents(
          yield* endRunlessRootTurns({
            threadId,
            providerInstanceId: selection.instanceId,
            projection: { nodes: [node()], providerTurns: [], turnItems: [assistant, command] },
            status: "completed",
            now,
            emitted: [],
            allocateEventId,
          }),
        );
        assert.deepEqual(
          rootEvents.map((event) => event.type),
          ["node.updated", "turn-item.updated", "turn-item.updated"],
        );
        assert.equal(
          rootEvents[1]?.type === "turn-item.updated" &&
            rootEvents[1].payload.type === "assistant_message"
            ? rootEvents[1].payload.streaming
            : undefined,
          false,
        );
        assert.equal(
          rootEvents[2]?.type === "turn-item.updated" ? rootEvents[2].payload.status : undefined,
          "failed",
        );
        const nativeActivity = decodeNativeOrchestrationV2TurnItem({
          ...userItem(),
          runId: null,
          context: {
            version: 1,
            records: [
              {
                version: 1,
                kind: "environment",
                environmentId: "sdk-server",
                contextId: "sdk-context",
                label: "SDK",
              },
            ],
          },
        });
        const nativeEnded = nativeEvents(
          yield* endRunlessRootTurns({
            threadId,
            providerInstanceId: selection.instanceId,
            projection: { nodes: [node()], providerTurns: [], turnItems: [nativeActivity] },
            status: "cancelled",
            now,
            emitted: [],
            allocateEventId,
          }),
        );
        const nativeItem = nativeEnded.find((event) => event.type === "turn-item.updated");
        assert.equal(nativeItem?.payload.type, "user_message");
        if (nativeItem?.payload.type !== "user_message" || nativeActivity.type !== "user_message")
          throw new Error("missing native user item");
        assert.equal(nativeItem.payload.context, nativeActivity.context);
        assert.equal(nativeItem.payload.context?.records[0]?.kind, "environment");
      }),
  );
});
