import { assert, it } from "@effect/vitest";
import * as NodeServices from "@effect/platform-node/NodeServices";
import {
  MessageId,
  NodeId,
  ProjectId,
  ProviderInstanceId,
  ProviderSessionId,
  RunAttemptId,
  RunId,
  ThreadId,
} from "@t3tools/contracts";
import * as Product from "@t3tools/contracts/single-server";
import * as IdAllocator from "@t3tools/provider-core/server/IdAllocator";
import * as McpProviderSessions from "@t3tools/provider-core/server/single-server/McpProviderSessions";
import * as Adapter from "@t3tools/provider-core/server/single-server/ProviderAdapter";
import * as TestProviderHost from "@t3tools/provider-testing/TestProviderHost";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as Fiber from "effect/Fiber";
import * as Layer from "effect/Layer";
import * as Queue from "effect/Queue";
import * as Schema from "effect/Schema";
import * as Stream from "effect/Stream";
import { MuseSettings } from "../settings.ts";
import type { MuseSdkHost } from "./sdk.ts";
import { makeMuseAdapterV2 } from "./single-server/adapter.ts";

const decodeMuseSettings = Schema.decodeSync(MuseSettings);
const decodeAdapterProviderAdapterV2Event = Schema.decodeUnknownSync(
  Adapter.ProviderAdapterV2Event,
);
const decodeProductOrchestrationV2AppThread = Schema.decodeUnknownSync(
  Product.OrchestrationV2AppThread,
);

const layer = Layer.mergeAll(
  NodeServices.layer,
  IdAllocator.layer,
  McpProviderSessions.layer,
  TestProviderHost.layer().pipe(Layer.provide(NodeServices.layer)),
);
const threadId = ThreadId.make("product-muse-thread");
const instanceId = ProviderInstanceId.make("product-muse");
const modelSelection = { instanceId, model: "synthetic-model" };
const runtimePolicy = Adapter.ProviderAdapterV2RuntimePolicy.make({
  cwd: null,
  runtimeMode: "approval-required",
  interactionMode: "default",
});

// Only the SDK transport is synthetic. The real product engine owns sessions,
// projections, credentials, permission profiles, steering and cancellation.
const makeHarness = Effect.fnUntraced(function* () {
  const requests = yield* Queue.unbounded<{
    method: string;
    params: Record<string, unknown>;
    commandId?: string;
  }>();
  const closed = Promise.withResolvers<void>();
  const exited = Promise.withResolvers<Awaited<MuseSdkHost["exited"]>>();
  let notify: Parameters<MuseSdkHost["connection"]["onNotification"]>[0] = () => {};
  let sequence = 0;
  let sessionId = "";
  const respond = async (method: string, params: Record<string, unknown>, commandId?: string) => {
    Queue.offerUnsafe(requests, { method, params, ...(commandId ? { commandId } : {}) });
    if (method === "session/start") {
      sessionId = String(params.sessionId);
      return {
        session: { sessionId, modelId: "synthetic-model", activeTurnId: null },
        history: { items: [] },
      };
    }
    return { turnId: commandId ?? params.expectedTurnId };
  };
  const host: MuseSdkHost = {
    connection: {
      mintCommandId: () => `synthetic-${++sequence}`,
      request: (method, params = {}) => respond(method, params),
      command: (method, params, options) => respond(method, params, options?.commandId),
      onNotification: (handler) => {
        notify = handler;
      },
      onProtocolError: () => {},
      onServerRequest: () => {},
      closed: closed.promise,
    },
    initializeResult: { grantedCapabilities: ["sessionMcp"] },
    exited: exited.promise,
    close: async () => {
      closed.resolve();
      exited.resolve({ code: 0, signal: null });
    },
  };
  const sessions = yield* McpProviderSessions.McpProviderSessions;
  yield* sessions.set({
    threadId,
    providerSessionId: "synthetic-session",
    providerInstanceId: instanceId,
    endpoint: "http://synthetic.invalid/mcp",
    authorizationHeader: "Bearer synthetic-token",
    browserToolsAvailable: false,
  });
  const adapter = yield* makeMuseAdapterV2({
    instanceId,
    settings: decodeMuseSettings({ enabled: true }),
    environment: {},
    createHost: async () => host,
  });
  const runtime = yield* adapter.openSession({
    threadId,
    providerSessionId: ProviderSessionId.make("synthetic-session"),
    modelSelection,
    runtimePolicy,
  });
  const events = yield* Queue.unbounded<Adapter.ProviderAdapterV2Event>();
  yield* runtime.events.pipe(
    Stream.runForEach((event) =>
      Effect.gen(function* () {
        decodeAdapterProviderAdapterV2Event(event);
        yield* Queue.offer(events, event);
      }),
    ),
    Effect.forkScoped,
  );
  const providerThread = yield* runtime.ensureThread({ threadId, modelSelection, runtimePolicy });
  const now = yield* DateTime.now;
  const appThread: Product.OrchestrationV2AppThread = {
    id: threadId,
    projectId: ProjectId.make("synthetic-project"),
    title: "Product Muse",
    createdBy: "user",
    creationSource: "web",
    providerInstanceId: instanceId,
    modelSelection,
    runtimeMode: runtimePolicy.runtimeMode,
    interactionMode: "default",
    branch: null,
    worktreePath: null,
    activeProviderThreadId: providerThread.id,
    lineage: { parentThreadId: null, relationshipToParent: null, rootThreadId: threadId },
    forkedFrom: null,
    createdAt: now,
    updatedAt: now,
    archivedAt: null,
    settledOverride: null,
    settledAt: null,
    lastVisitedAt: null,
    deletedAt: null,
    linkOrigin: { sessionId: "synthetic-credential", label: "Guest", access: "read-only" },
    workflowRun: { runId: "synthetic-workflow-run", workflow: "Review", step: "Inspect" },
  };
  const input: Adapter.ProviderAdapterV2TurnInput = {
    appThread,
    threadId,
    runId: RunId.make("synthetic-run"),
    runOrdinal: 1,
    providerTurnOrdinal: 1,
    attemptId: RunAttemptId.make("synthetic-attempt"),
    rootNodeId: NodeId.make("synthetic-root"),
    providerThread,
    modelSelection,
    runtimePolicy,
    message: {
      messageId: MessageId.make("synthetic-message"),
      text: "Inspect the parser",
      attachments: [],
      createdBy: "user",
      creationSource: "web",
    },
  };
  const takeCall = Effect.fnUntraced(function* (method: string) {
    while (true) {
      const call = yield* Queue.take(requests);
      if (call.method === method) return call;
    }
  });
  const takeEvent = <Type extends Adapter.ProviderAdapterV2Event["type"]>(type: Type) =>
    Stream.fromQueue(events).pipe(
      Stream.filter(
        (event): event is Extract<Adapter.ProviderAdapterV2Event, { type: Type }> =>
          event.type === type,
      ),
      Stream.take(1),
      Stream.runHead,
      Effect.map((value) => {
        if (value._tag === "None") throw new Error(`Missing ${type}`);
        return value.value;
      }),
    );
  const emit = (method: string, params: Record<string, unknown>) =>
    Effect.sync(() => notify({ jsonrpc: "2.0", method, params: { sessionId, ...params } }));
  return { runtime, input, takeCall, takeEvent, emit };
});

it.effect(
  "product Muse projects real native children with local workflow and credential provenance",
  () =>
    Effect.gen(function* () {
      const harness = yield* makeHarness();
      const started = yield* harness.takeCall("session/start");
      assert.strictEqual(started.params.permissionProfile, ":ask-me");
      assert.deepEqual(started.params.config, {
        mcpServers: {
          "t3-code": {
            transport: "streamableHttp",
            mode: "optional",
            url: "http://synthetic.invalid/mcp",
            headers: { Authorization: "Bearer synthetic-token" },
          },
        },
      });
      yield* harness.runtime.startTurn(harness.input);
      const call = yield* harness.takeCall("turn/start");
      yield* harness.emit("item/started", {
        turnId: call.commandId,
        item: {
          itemId: "native-child-item",
          kind: "subagent",
          revision: 1,
          status: "inProgress",
          turnId: call.commandId,
          subagentId: "native-child",
          controlStatus: "running",
          childSessionId: "native-child-session",
          objective: "Check the parser",
          role: "general-purpose",
        },
      });
      const created = yield* harness.takeEvent("app_thread.created");
      decodeProductOrchestrationV2AppThread(created.appThread);
      assert.deepEqual(created.appThread.linkOrigin, harness.input.appThread.linkOrigin);
      assert.deepEqual(created.appThread.workflowRun, {
        runId: "synthetic-workflow-run",
        workflow: "Review",
        step: "Inspect",
      });
      assert.isFalse("environmentId" in created.appThread.workflowRun!);
      yield* harness.emit("turn/completed", { turnId: call.commandId, terminal: "completed" });
      assert.strictEqual((yield* harness.takeEvent("turn.terminal")).status, "completed");
    }).pipe(Effect.scoped, Effect.provide(layer)),
);

it.effect(
  "product Muse steers the actual turn and confirms interruption from native completion",
  () =>
    Effect.gen(function* () {
      const harness = yield* makeHarness();
      yield* harness.runtime.startTurn(harness.input);
      const call = yield* harness.takeCall("turn/start");
      const running = yield* harness.takeEvent("provider_turn.updated");
      const steer = harness.runtime.steerTurn;
      assert.isDefined(steer);
      yield* steer!({
        threadId,
        runId: harness.input.runId,
        providerThread: harness.input.providerThread,
        providerTurnId: running.providerTurn.id,
        message: { ...harness.input.message, text: "Inspect cancellation too" },
      });
      assert.strictEqual(
        (yield* harness.takeCall("turn/steer")).params.expectedTurnId,
        call.commandId,
      );
      const stopped = yield* harness.runtime
        .interruptTurn({
          providerThread: harness.input.providerThread,
          providerTurnId: running.providerTurn.id,
        })
        .pipe(Effect.forkScoped);
      assert.strictEqual((yield* harness.takeCall("turn/interrupt")).params.turnId, call.commandId);
      yield* harness.emit("turn/completed", { turnId: call.commandId, terminal: "cancelled" });
      yield* Fiber.join(stopped);
      assert.strictEqual((yield* harness.takeEvent("turn.terminal")).status, "interrupted");
    }).pipe(Effect.scoped, Effect.provide(layer)),
);
