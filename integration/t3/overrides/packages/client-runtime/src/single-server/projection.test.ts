import { describe, expect, expectTypeOf, it } from "vite-plus/test";
import * as Native from "@t3tools/contracts";
import * as Product from "@t3tools/contracts/single-server";
import * as Schema from "effect/Schema";
import { applyOrchestrationV2ProjectionEvent } from "../core/orchestrationV2Projection.ts";
import { mergeOlderHistoryIntoProjection } from "../core/threadHistoryMerge.ts";
import {
  deriveLatestContextWindowSnapshot,
  latestProviderTurnTokenUsage,
} from "./state/context-window.ts";
import {
  resolveV2ItemSupport as productItemSupport,
  EMPTY_V2_ITEM_SUPPORT as PRODUCT_EMPTY_SUPPORT,
} from "./state/item-support.ts";
import {
  resolveV2ItemSupport as nativeItemSupport,
  EMPTY_V2_ITEM_SUPPORT as NATIVE_EMPTY_SUPPORT,
} from "../state/itemSupport.ts";
import { deriveThreadTurnSubagents as deriveProductSubagents } from "./state/thread-subagents.ts";
import { deriveThreadTurnSubagents as deriveNativeSubagents } from "../state/threadSubagents.ts";
import {
  v2MessageRow,
  v2Now,
  v2Projection,
  v2ThreadId,
} from "../state/orchestrationV2TestFixtures.ts";

const decodeProductContext = Schema.decodeUnknownSync(Product.OrchestrationMessageContext);
const decodeProductWorkflowOrigin = Schema.decodeUnknownSync(Product.OrchestrationV2WorkflowOrigin);
const decodeProductEvent = Schema.decodeUnknownSync(
  Schema.toCodecJson(Product.OrchestrationV2DomainEvent),
);
const encodeProductItem = Schema.encodeSync(Schema.toCodecJson(Product.OrchestrationV2TurnItem));
const decodeNativeContext = Schema.decodeUnknownSync(Native.OrchestrationMessageContext);
const decodeNativeEvent = Schema.decodeUnknownSync(Native.OrchestrationV2DomainEvent);

// The two wire formats intentionally differ. Their opaque leaves must survive the same reducers.
describe("projection family specialization", () => {
  it("keeps concrete subagent rows and native remote ownership in their own families", () => {
    const productSubagent = {
      id: Native.NodeId.make("worker"),
      threadId: v2ThreadId,
      runId: null,
      parentNodeId: Native.NodeId.make("parent"),
      origin: "app_owned",
      createdBy: "agent",
      driver: Native.ProviderDriverKind.make("codex"),
      providerInstanceId: Native.ProviderInstanceId.make("codex"),
      providerThreadId: null,
      childThreadId: Native.ThreadId.make("child"),
      nativeTaskRef: null,
      prompt: "Do the thing",
      title: "Worker",
      model: "fixture",
      status: "running",
      result: null,
      startedAt: v2Now,
      completedAt: null,
      updatedAt: v2Now,
    } satisfies Product.OrchestrationV2Subagent;
    const remoteChild = {
      environmentId: Native.EnvironmentId.make("native-subagent-fixture-only"),
      threadId: Native.ThreadId.make("remote-child"),
      label: "Remote",
    };
    const nativeSubagent = {
      ...productSubagent,
      childThreadId: null,
      remoteChild,
    } satisfies Native.OrchestrationV2Subagent;
    const product = deriveProductSubagents({ runs: [], subagents: [productSubagent] });
    const native = deriveNativeSubagents({ runs: [], subagents: [nativeSubagent] });
    expectTypeOf<
      NonNullable<typeof product>["subagents"][number]
    >().toEqualTypeOf<Product.OrchestrationV2Subagent>();
    expectTypeOf<
      NonNullable<typeof native>["subagents"][number]
    >().toEqualTypeOf<Native.OrchestrationV2Subagent>();
    expect(product?.subagents[0]).toBe(productSubagent);
    expect(product?.liveCount).toBe(1);
    expect(JSON.stringify(product)).not.toContain("environmentId");
    expect(native?.subagents[0]).toBe(nativeSubagent);
    expect(native?.subagents[0]?.remoteChild).toBe(remoteChild);
  });
  it("preserves product context v2, ID-free delegation/workflow and credential fencing through updates and history", () => {
    const context = decodeProductContext({
      version: 1,
      records: [
        {
          version: 1,
          kind: "thread",
          contextId: "context-product",
          label: "Parent",
          title: "Parent",
          threadId: "parent",
        },
        {
          version: 1,
          kind: "response",
          contextId: "quoted-product",
          label: "Quoted",
          itemId: "quoted-item",
          citation: {
            version: 2,
            threadId: "parent",
            messageId: "quoted-message",
            text: "quoted",
            start: 0,
            end: 6,
            prefix: "",
            suffix: "",
          },
          subagents: [{ threadId: "quoted-child", title: "Child" }],
        },
      ],
    });
    const source = v2MessageRow("new", 3);
    const olderSource = v2MessageRow("older", 1);
    if (source.item.type !== "user_message" || olderSource.item.type !== "user_message")
      throw new Error("Expected user-message fixtures");
    const row = {
      ...source,
      item: { ...source.item, context },
    } satisfies Product.OrchestrationV2ProjectedTurnItem;
    const older = {
      ...olderSource,
      item: { ...olderSource.item, context },
    } satisfies Product.OrchestrationV2ProjectedTurnItem;
    const delegatedFrom = { threadId: Native.ThreadId.make("parent"), title: "Parent" };
    const workflowRun = decodeProductWorkflowOrigin({
      runId: "workflow-1",
      workflow: "fixture",
      step: "agent",
    });
    const linkOrigin = {
      sessionId: "credential-fixture",
      label: "Restricted",
      access: "read-only" as const,
    };
    const projection: Product.OrchestrationV2ThreadProjection = {
      ...v2Projection,
      thread: { ...v2Projection.thread, delegatedFrom, workflowRun, linkOrigin },
      messages: [],
      subagents: [],
      turnItems: [row.item],
      visibleTurnItems: [row],
    };
    expect(latestProviderTurnTokenUsage([], projection)).toBeNull();
    expect(
      deriveLatestContextWindowSnapshot(projection.visibleTurnItems, {
        usedTokens: 40,
        maxTokens: 100,
        updatedAt: "2026-06-20T00:00:00.000Z",
      }),
    ).toMatchObject({ usedTokens: 40, remainingTokens: 60 });
    const support = productItemSupport(projection, row.item.id);
    expectTypeOf<
      NonNullable<typeof support.item>
    >().toEqualTypeOf<Product.OrchestrationV2TurnItem>();
    expect(support.item).toBe(row.item);
    expect(productItemSupport(projection, Native.TurnItemId.make("missing-product-item"))).toBe(
      PRODUCT_EMPTY_SUPPORT,
    );
    const event = decodeProductEvent({
      id: "update-product",
      type: "turn-item.updated",
      threadId: v2ThreadId,
      occurredAt: "2026-06-20T00:00:01.000Z",
      payload: encodeProductItem({
        ...row.item,
        text: "updated",
      }),
    });
    const updated = applyOrchestrationV2ProjectionEvent(projection, event)!;
    const result = mergeOlderHistoryIntoProjection(updated, [older]);
    expect(result.thread.delegatedFrom).toEqual(delegatedFrom);
    expect(result.thread.workflowRun).toEqual(workflowRun);
    expect(result.thread.linkOrigin).toBe(linkOrigin);
    expect(result.visibleTurnItems.map((entry) => entry.sourceItemId)).toEqual([
      older.sourceItemId,
      row.sourceItemId,
    ]);
    const current = result.turnItems.find((entry) => entry.id === row.item.id);
    if (current?.type !== "user_message") throw new Error("Missing updated message");
    expect(current.text).toBe("updated");
    expect(current.context).toEqual(context);
    expect(JSON.stringify(result)).not.toContain("environmentId");
  });
  it("retains native opaque ownership/context leaves without rebuilding them", () => {
    const environmentId = Native.EnvironmentId.make("native-fixture-only");
    const context = decodeNativeContext({
      version: 1,
      records: [
        {
          version: 1,
          kind: "thread",
          contextId: "context-native",
          label: "Parent",
          title: "Parent",
          environmentId,
          threadId: "parent",
        },
      ],
    });
    const source = v2MessageRow("native-new", 3);
    const olderSource = v2MessageRow("native-older", 1);
    if (source.item.type !== "user_message" || olderSource.item.type !== "user_message")
      throw new Error("Expected user-message fixtures");
    const row = { ...source, item: { ...source.item, context } };
    const older = { ...olderSource, item: { ...olderSource.item, context } };
    const delegatedFrom = {
      environmentId,
      threadId: Native.ThreadId.make("parent"),
      title: "Parent",
    };
    const projection: Native.OrchestrationV2ThreadProjection = {
      ...v2Projection,
      thread: { ...v2Projection.thread, delegatedFrom },
      turnItems: [row.item],
      visibleTurnItems: [row],
    };
    const support = nativeItemSupport(projection, row.item.id);
    expectTypeOf<
      NonNullable<typeof support.item>
    >().toEqualTypeOf<Native.OrchestrationV2TurnItem>();
    expect(support.item).toBe(row.item);
    expect(nativeItemSupport(projection, Native.TurnItemId.make("missing-native-item"))).toBe(
      NATIVE_EMPTY_SUPPORT,
    );
    const event = decodeNativeEvent({
      id: "visit-native",
      type: "thread.visit-recorded",
      threadId: v2ThreadId,
      occurredAt: v2Now,
      payload: { lastVisitedAt: v2Now },
    });
    const updated = applyOrchestrationV2ProjectionEvent(projection, event)!;
    const result = mergeOlderHistoryIntoProjection(updated, [older]);
    expect(result.thread.delegatedFrom).toBe(delegatedFrom);
    expect(result.thread.lastVisitedAt).toBe(v2Now);
    const current = result.turnItems.find((entry) => entry.id === row.item.id);
    if (current?.type !== "user_message") throw new Error("Missing native message");
    expect(current.context).toBe(context);
    expect(result.visibleTurnItems.map((entry) => entry.sourceItemId)).toEqual([
      older.sourceItemId,
      row.sourceItemId,
    ]);
  });
});
