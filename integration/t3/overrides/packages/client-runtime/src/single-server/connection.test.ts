import { describe, expect, it } from "@effect/vitest";
import { ORCHESTRATION_V2_WS_METHODS, ThreadId, ThreadRef } from "@t3tools/contracts/single-server";
import { WS_METHODS } from "@t3tools/contracts";
import { RpcClientError } from "effect/rpc";
import { request, subscribe } from "./rpc.ts";
import * as Context from "effect/Context";
import * as Deferred from "effect/Deferred";
import * as Effect from "effect/Effect";
import * as Exit from "effect/Exit";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as Queue from "effect/Queue";
import * as Ref from "effect/Ref";
import * as Schema from "effect/Schema";
import * as Scope from "effect/Scope";
import * as Stream from "effect/Stream";
import * as SubscriptionRef from "effect/SubscriptionRef";
import * as TestClock from "effect/testing/TestClock";
import { ConnectionError } from "./model.ts";
import { CurrentServerSource, ServerConnection, SessionOwner, layer } from "./connection.ts";
import { RpcSessionFactory, type ProtocolClient, type RpcSession } from "./session.ts";

const fixture = Effect.fn("SingleServerTest.fixture")(function* (
  ready = Effect.void,
  client: {
    [Tag in keyof ProtocolClient]?: (
      input: Parameters<ProtocolClient[Tag]>[0],
    ) => ReturnType<ProtocolClient[Tag]>;
  } = {},
  closeClient: Effect.Effect<void> = Effect.void,
) {
  const controls = yield* Queue.unbounded<Deferred.Deferred<never, ConnectionError>>();
  const opened = yield* Deferred.make<void>();
  const probed = yield* Queue.unbounded<void>();
  const releases = yield* Ref.make(0);
  const factory = RpcSessionFactory.of({
    connect: () =>
      Effect.gen(function* () {
        const closed = yield* Deferred.make<never, ConnectionError>();
        const session = yield* Effect.acquireRelease(
          Effect.succeed<RpcSession>({
            client: client as ProtocolClient,
            initialConfig: Effect.never,
            subscribeServerConfig: () => Stream.never,
            ready,
            probe: Queue.offer(probed, undefined).pipe(Effect.asVoid),
            inboundFrames: Effect.succeed(0),
            closed: Deferred.await(closed),
          }),
          () => Ref.update(releases, (count) => count + 1).pipe(Effect.andThen(closeClient)),
        );
        yield* Queue.offer(controls, closed);
        yield* Deferred.succeed(opened, undefined);
        return session;
      }),
  });
  const context = yield* Layer.build(
    layer.pipe(
      Layer.provide(
        Layer.mergeAll(
          Layer.succeed(CurrentServerSource, {
            load: Effect.succeed({
              httpUrl: "http://fixture.test",
              socketUrl: "ws://fixture.test/ws",
              label: "Fixture",
            }),
          }),
          Layer.succeed(RpcSessionFactory, factory),
        ),
      ),
    ),
  );
  const server = Context.get(context, ServerConnection);
  const phase = (value: string) =>
    SubscriptionRef.changes(server.state).pipe(
      Stream.filter((state) => state.phase === value),
      Stream.runHead,
    );
  return { server, controls, opened, probed, releases, phase };
});
describe("single-server connection", () => {
  it.effect(
    "binds effects/streams directly, probes retries, and replaces a lost session once",
    () =>
      Effect.gen(function* () {
        const scope = yield* Scope.make();
        yield* Effect.addFinalizer(() => Scope.close(scope, Exit.void));
        const h = yield* fixture().pipe(Scope.provide(scope));
        yield* h.phase("connected");
        const first = yield* SubscriptionRef.get(h.server.session);
        expect(Option.isSome(first)).toBe(true);
        expect(
          yield* h.server.run(
            SessionOwner.pipe(Effect.flatMap((owner) => SubscriptionRef.get(owner.session))),
          ),
        ).toEqual(first);
        expect(
          yield* h.server.runStream(Stream.fromEffect(SessionOwner)).pipe(Stream.runHead),
        ).toEqual(
          Option.some({
            state: h.server.state,
            session: h.server.session,
            prepared: h.server.prepared,
          }),
        );
        yield* h.server.retryNow();
        yield* Queue.take(h.probed);
        expect(yield* SubscriptionRef.get(h.server.session)).toEqual(first);
        const closed = yield* Queue.take(h.controls);
        yield* Deferred.fail(closed, new ConnectionError({ message: "fixture disconnect" }));
        yield* h.phase("retrying");
        yield* h.server.retryNow();
        yield* h.phase("connected");
        const second = yield* SubscriptionRef.get(h.server.session);
        expect(second).not.toEqual(first);
        expect(yield* Ref.get(h.releases)).toBe(1);
        yield* h.server.disconnect;
        yield* h.phase("available");
        expect(yield* Ref.get(h.releases)).toBe(2);
        expect(yield* SubscriptionRef.get(h.server.session)).toEqual(Option.none());
      }),
  );
  it.effect("keeps a mounted chat subscribed when the old RPC client interrupts its streams", () =>
    Effect.gen(function* () {
      const active = yield* Deferred.make<never>();
      const closing = yield* Deferred.make<void>();
      const released = yield* Deferred.make<void>();
      const subscribed = yield* Deferred.make<void>();
      const resumed = yield* Deferred.make<void>();
      let opens = 0;
      const h = yield* fixture(
        Effect.void,
        {
          [ORCHESTRATION_V2_WS_METHODS.subscribeThread]: () =>
            Stream.fromEffect(
              Effect.gen(function* () {
                if (++opens === 1) {
                  yield* Deferred.succeed(subscribed, undefined);
                  return yield* Deferred.await(active);
                }
                yield* Deferred.succeed(resumed, undefined);
                return yield* Effect.never;
              }),
            ),
        },
        Deferred.interrupt(active).pipe(
          Effect.andThen(Deferred.succeed(closing, undefined)),
          Effect.andThen(Deferred.await(released)),
        ),
      );
      yield* h.phase("connected");
      const reader = yield* h.server
        .runStream(
          subscribe(ORCHESTRATION_V2_WS_METHODS.subscribeThread, {
            threadId: ThreadId.make("chat"),
          }),
        )
        .pipe(Stream.runDrain, Effect.forkChild);
      yield* Deferred.await(subscribed);
      const closed = yield* Queue.take(h.controls);
      yield* Deferred.fail(closed, new ConnectionError({ message: "Socket closed" }));
      yield* Deferred.await(closing);
      const duringTeardown = yield* SubscriptionRef.get(h.server.session);
      yield* Deferred.succeed(released, undefined);
      yield* h.phase("retrying");
      expect(duringTeardown).toEqual(Option.none());
      expect(reader.pollUnsafe()).toBeUndefined();
      yield* h.server.retryNow();
      yield* h.phase("connected");
      yield* Deferred.await(resumed);
      expect(opens).toBe(2);
    }),
  );
  it.effect("never replays a failed mutation when a replacement session becomes ready", () =>
    Effect.gen(function* () {
      let calls = 0;
      const client: Partial<ProtocolClient> = {
        [WS_METHODS.serverUpdateSettings]: () =>
          Effect.sync(() => {
            calls += 1;
          }).pipe(
            Effect.andThen(
              Effect.fail(
                new RpcClientError.RpcClientError({
                  reason: new RpcClientError.RpcClientDefect({
                    message: "Fixture transport loss",
                    cause: null,
                  }),
                }),
              ),
            ),
          ),
      };
      const h = yield* fixture(Effect.void, client);
      yield* h.phase("connected");
      const result = yield* h.server
        .run(request(WS_METHODS.serverUpdateSettings, { patch: {} }))
        .pipe(Effect.exit);
      expect(Exit.isFailure(result)).toBe(true);
      expect(calls).toBe(1);
      const closed = yield* Queue.take(h.controls);
      yield* Deferred.fail(closed, new ConnectionError({ message: "fixture disconnect" }));
      yield* h.phase("retrying");
      yield* h.server.retryNow();
      yield* h.phase("connected");
      expect(calls).toBe(1);
    }),
  );
  it.effect("disconnect interrupts a pending initial sync and closes its session scope", () =>
    Effect.gen(function* () {
      const h = yield* fixture(Effect.never);
      yield* Deferred.await(h.opened);
      yield* h.server.disconnect;
      yield* h.phase("available");
      expect(yield* Ref.get(h.releases)).toBe(1);
      expect(yield* SubscriptionRef.get(h.server.prepared)).toEqual(Option.none());
    }),
  );
  it.effect("bounds a stalled initial sync and releases its socket before retrying", () =>
    Effect.gen(function* () {
      const h = yield* fixture(Effect.never);
      yield* Deferred.await(h.opened);
      yield* TestClock.adjust("75 seconds");
      yield* h.phase("retrying");
      expect(yield* Ref.get(h.releases)).toBe(1);
      expect(yield* SubscriptionRef.get(h.server.session)).toEqual(Option.none());
    }),
  );
  it("rejects foreign namespace arguments in the product reference contract", () => {
    const decode = Schema.decodeUnknownSync(ThreadRef);
    expect(decode({ threadId: "thread-a" })).toEqual({ threadId: "thread-a" });
    expect(() => decode({ threadId: "thread-a", environmentId: "foreign" })).toThrow();
  });
});
