import { expect, it } from "@effect/vitest";
import { ServerConnection } from "@t3tools/client-runtime/single-server/connection";
import { createAtomCommandScheduler } from "@t3tools/client-runtime/single-server/state/runtime";
import {
  CommandId,
  MessageId,
  ORCHESTRATION_V2_WS_METHODS,
  OrchestrationV2DispatchCommandError,
  ThreadId,
} from "@t3tools/contracts/single-server";
import * as Deferred from "effect/Deferred";
import * as Effect from "effect/Effect";
import * as Fiber from "effect/Fiber";
import * as Option from "effect/Option";
import * as Queue from "effect/Queue";
import * as SubscriptionRef from "effect/SubscriptionRef";
import * as RpcClientError from "effect/rpc/RpcClientError";
import * as TestClock from "effect/testing/TestClock";
import { singleServerCommandFixture } from "../../test/singleServerCommandFixture";
import { makeThreadProjectionFixture } from "../test-fixtures";
import { settleThread, startThreadTurn, type StartThreadTurnInput } from "./operations";

const turn = {
  commandId: CommandId.make("send"),
  threadId: ThreadId.make("first"),
  message: { messageId: MessageId.make("question"), role: "user", text: "Hello", attachments: [] },
  runtimeMode: "full-access",
  interactionMode: "default",
} satisfies StartThreadTurnInput;

const fixture = (client: Parameters<typeof singleServerCommandFixture>[0]) =>
  Effect.acquireDisposable(Effect.promise(() => singleServerCommandFixture(client))).pipe(
    Effect.map((rpc) => ({
      ...rpc,
      send: (input: StartThreadTurnInput = turn) =>
        rpc.run(startThreadTurn(input).pipe(Effect.provideService(ServerConnection, rpc.server))),
    })),
  );

const lost = new RpcClientError.RpcClientError({
  reason: new RpcClientError.RpcClientDefect({
    message: "Socket closed",
    cause: new Error("Closed"),
  }),
});

function savedMessage() {
  const projection = makeThreadProjectionFixture();
  return {
    ...projection,
    thread: { ...projection.thread, id: turn.threadId },
    messages: [
      {
        createdBy: "user",
        creationSource: "web",
        id: turn.message.messageId,
        threadId: turn.threadId,
        runId: null,
        nodeId: null,
        role: "user",
        text: turn.message.text,
        attachments: [],
        streaming: false,
        createdAt: projection.updatedAt,
        updatedAt: projection.updatedAt,
      },
    ],
  } satisfies typeof projection;
}

it.effect("releases the chat after one unanswered send on a live socket", () =>
  Effect.gen(function* () {
    const sent = yield* Deferred.make<void>();
    const commands: CommandId[] = [];
    const rpc = yield* fixture({
      [ORCHESTRATION_V2_WS_METHODS.getThreadProjection]: () => Effect.never,
      [ORCHESTRATION_V2_WS_METHODS.dispatchCommand]: (command) =>
        Effect.gen(function* () {
          commands.push(command.commandId);
          if (command.type === "message.dispatch") {
            yield* Deferred.succeed(sent, undefined);
            return yield* Effect.never;
          }
          return { sequence: 1 };
        }),
    });
    const scheduler = createAtomCommandScheduler();
    const serial = { mode: "serial", key: (id: ThreadId) => id } as const;
    const send = yield* scheduler
      .schedule(rpc.registry, serial, turn.threadId, rpc.send())
      .pipe(Effect.flip, Effect.forkChild);
    yield* Deferred.await(sent);
    const next = (threadId: ThreadId, id: string) =>
      scheduler.schedule(
        rpc.registry,
        serial,
        threadId,
        rpc.run(settleThread({ threadId, commandId: CommandId.make(id) })),
      );
    const blocked = yield* next(turn.threadId, "next").pipe(Effect.forkChild);
    yield* next(ThreadId.make("other"), "independent");
    yield* TestClock.adjust("59 seconds");
    expect(send.pollUnsafe()).toBeUndefined();
    expect(blocked.pollUnsafe()).toBeUndefined();
    expect(commands).toEqual(["send", "independent"]);
    yield* TestClock.adjust("1 second");
    expect(send.pollUnsafe()).toBeDefined();
    expect((yield* Fiber.join(send))._tag).toBe("ServerRpcUnavailableError");
    expect(blocked.pollUnsafe()).toBeDefined();
    yield* Fiber.join(blocked);
    expect(commands).toEqual(["send", "independent", "next"]);
  }),
);

it.effect("does not wait for a replacement when the client has no session to send on", () =>
  Effect.gen(function* () {
    const rpc = yield* fixture({});
    yield* SubscriptionRef.set(rpc.server.session, Option.none());
    const send = yield* rpc.send().pipe(Effect.flip, Effect.forkChild);
    yield* TestClock.adjust("1 second");
    expect(send.pollUnsafe()).toBeDefined();
    expect((yield* Fiber.join(send)).message).toBe("Server is not connected.");
  }),
);

it.effect("reports uncertain delivery if the supervisor stops after a lost reply", () =>
  Effect.gen(function* () {
    const sent = yield* Deferred.make<void>();
    let attempts = 0;
    const rpc = yield* fixture({
      [ORCHESTRATION_V2_WS_METHODS.dispatchCommand]: () =>
        Effect.gen(function* () {
          attempts++;
          yield* Deferred.succeed(sent, undefined);
          return yield* lost;
        }),
    });
    const send = yield* rpc.send().pipe(Effect.flip, Effect.forkChild);
    yield* Deferred.await(sent);
    yield* Effect.promise(() => rpc.disconnect());
    yield* TestClock.adjust("1 second");
    expect(send.pollUnsafe()).toBeDefined();
    const failure = yield* Fiber.join(send);
    expect(failure._tag).toBe("ServerRpcUnavailableError");
    expect(failure.message).toContain("Check the chat before sending again.");
    expect(attempts).toBe(1);
  }),
);

it.effect.each(["confirmed", "interrupted"] as const)(
  "checks the saved message after three lost replies without a fourth send (%s read)",
  (outcome) =>
    Effect.gen(function* () {
      const sent = yield* Queue.unbounded<void>();
      const ids: CommandId[] = [];
      const reads: ThreadId[] = [];
      const rpc = yield* fixture({
        [ORCHESTRATION_V2_WS_METHODS.dispatchCommand]: (command) =>
          Effect.gen(function* () {
            ids.push(command.commandId);
            yield* Queue.offer(sent, undefined);
            return yield* lost;
          }),
        [ORCHESTRATION_V2_WS_METHODS.getThreadProjection]: ({ threadId }) =>
          Effect.gen(function* () {
            reads.push(threadId);
            if (outcome === "interrupted") return yield* Effect.interrupt;
            return savedMessage();
          }),
      });
      const first = Option.getOrThrow(yield* SubscriptionRef.get(rpc.server.session));
      const send = yield* rpc.send().pipe(Effect.forkChild);
      for (let attempt = 0; attempt < 3; attempt++) {
        yield* Queue.take(sent);
        expect(reads).toEqual([]);
        yield* SubscriptionRef.set(rpc.server.session, Option.some({ ...first }));
      }
      if (outcome === "interrupted") {
        expect((yield* Effect.flip(Fiber.join(send)))._tag).toBe("ServerRpcUnavailableError");
      } else {
        expect(yield* Fiber.join(send)).toEqual({ confirmedMessageId: turn.message.messageId });
      }
      expect(ids).toEqual(["send", "send", "send"]);
      expect(reads).toEqual([turn.threadId]);
    }),
);

it.effect.each(["matching", "other message", "other chat", "late receipt"] as const)(
  "checks a slow send against the server without replaying it (%s)",
  (scenario) =>
    Effect.gen(function* () {
      const saved = savedMessage();
      const reply = yield* Deferred.make<{ sequence: number }>();
      let attempts = 0;
      const rpc = yield* fixture({
        [ORCHESTRATION_V2_WS_METHODS.dispatchCommand]: () =>
          Effect.gen(function* () {
            attempts++;
            return yield* Deferred.await(reply);
          }),
        [ORCHESTRATION_V2_WS_METHODS.getThreadProjection]: () =>
          Effect.succeed({
            ...saved,
            thread:
              scenario === "other chat"
                ? { ...saved.thread, id: ThreadId.make("other") }
                : saved.thread,
            messages: saved.messages.map((item) =>
              scenario === "matching" || scenario === "other chat"
                ? item
                : { ...item, id: MessageId.make("same-text") },
            ),
          }),
      });
      const send = yield* rpc.send().pipe(Effect.forkChild);
      yield* TestClock.adjust("59 seconds");
      if (scenario === "late receipt") yield* Deferred.succeed(reply, { sequence: 14 });
      yield* TestClock.adjust("1 second");
      expect(send.pollUnsafe()).toBeDefined();
      if (scenario === "matching") {
        expect(yield* Fiber.join(send)).toEqual({ confirmedMessageId: turn.message.messageId });
      } else if (scenario === "late receipt") {
        expect(yield* Fiber.join(send)).toEqual({ sequence: 14 });
      } else {
        expect((yield* Effect.flip(Fiber.join(send)))._tag).toBe("ServerRpcUnavailableError");
      }
      expect(attempts).toBe(1);
    }),
);

it.effect("does not retry a refusal or a send with its own retry queue", () =>
  Effect.gen(function* () {
    const denied = new OrchestrationV2DispatchCommandError({
      commandId: turn.commandId,
      commandType: "message.dispatch",
      message: "Refused",
    });
    const calls: CommandId[] = [];
    const rpc = yield* fixture({
      [ORCHESTRATION_V2_WS_METHODS.dispatchCommand]: (command) => {
        calls.push(command.commandId);
        return Effect.fail(command.commandId === turn.commandId ? denied : lost);
      },
    });
    expect(yield* Effect.flip(rpc.send())).toBe(denied);
    const independent = {
      ...turn,
      commandId: CommandId.make("own-queue"),
      resendAfterSocketLoss: false,
    };
    expect(yield* Effect.flip(rpc.send(independent))).toBe(lost);
    expect(calls).toEqual(["send", "own-queue"]);
  }),
);
