import * as Clock from "effect/Clock";
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as Exit from "effect/Exit";

import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as Queue from "effect/Queue";
import * as Random from "effect/Random";
import * as Schema from "effect/Schema";

import * as Stream from "effect/Stream";
import * as SubscriptionRef from "effect/SubscriptionRef";
import { retryDelayMs } from "../core/retry.ts";
import {
  ConnectionError,
  type ConnectionState,
  type NetworkStatus,
  type PreparedConnection,
  type ServerTarget,
} from "./model.ts";
import { RpcSessionFactory, type RpcSession } from "./session.ts";
export * from "./model.ts";
const isConnectionError = Schema.is(ConnectionError);

export class CurrentServerSource extends Context.Service<
  CurrentServerSource,
  {
    readonly load: Effect.Effect<ServerTarget, ConnectionError>;
  }
>()("@t3tools/client-runtime/single-server/connection/CurrentServerSource") {}
export class Connectivity extends Context.Reference<{
  readonly status: Effect.Effect<NetworkStatus>;
  readonly changes: Stream.Stream<NetworkStatus>;
}>("@t3tools/client-runtime/single-server/connection/Connectivity", {
  defaultValue: () => ({ status: Effect.succeed("unknown"), changes: Stream.never }),
}) {}
export class ConnectionWakeups extends Context.Reference<{
  readonly changes: Stream.Stream<unknown>;
}>("@t3tools/client-runtime/single-server/connection/ConnectionWakeups", {
  defaultValue: () => ({ changes: Stream.never }),
}) {}
export interface SessionOwnerService {
  readonly state: SubscriptionRef.SubscriptionRef<ConnectionState>;
  readonly session: SubscriptionRef.SubscriptionRef<Option.Option<RpcSession>>;
  readonly prepared: SubscriptionRef.SubscriptionRef<Option.Option<PreparedConnection>>;
}
export class SessionOwner extends Context.Service<SessionOwner, SessionOwnerService>()(
  "@t3tools/client-runtime/single-server/connection/SessionOwner",
) {}
export class ServerConnection extends Context.Service<
  ServerConnection,
  SessionOwnerService & {
    readonly networkStatus: SubscriptionRef.SubscriptionRef<NetworkStatus>;
    readonly connect: Effect.Effect<void>;
    readonly disconnect: Effect.Effect<void>;
    readonly retryNow: () => Effect.Effect<void>;
    readonly run: <A, E, R>(
      effect: Effect.Effect<A, E, R>,
    ) => Effect.Effect<A, E, Exclude<R, SessionOwner>>;
    readonly runStream: <A, E, R>(
      stream: Stream.Stream<A, E, R>,
    ) => Stream.Stream<A, E, Exclude<R, SessionOwner>>;
  }
>()("@t3tools/client-runtime/single-server/connection/ServerConnection") {}

type Signal = "connect" | "disconnect" | "retry" | "network" | "wakeup";
const make = Effect.gen(function* () {
  const source = yield* CurrentServerSource;
  const factory = yield* RpcSessionFactory;
  const connectivity = yield* Connectivity;
  const wakeups = yield* ConnectionWakeups;
  const networkStatus = yield* SubscriptionRef.make(yield* connectivity.status);
  const state = yield* SubscriptionRef.make<ConnectionState>({
    desired: true,
    network: yield* SubscriptionRef.get(networkStatus),
    phase: "connecting",
    stage: "preparing",
    attempt: 0,
    generation: 0,
    lastFailure: null,
    retryAt: null,
  });
  const session = yield* SubscriptionRef.make(Option.none<RpcSession>());
  const prepared = yield* SubscriptionRef.make(Option.none<PreparedConnection>());
  const signals = yield* Queue.unbounded<Signal>();
  let desired = true;
  let generation = 0;
  let failures = 0;
  let lastFailure: ConnectionError | null = null;
  const setState = (
    phase: ConnectionState["phase"],
    stage: ConnectionState["stage"] = null,
    retryAt: number | null = null,
  ) =>
    SubscriptionRef.get(networkStatus).pipe(
      Effect.flatMap((network) =>
        SubscriptionRef.set(state, {
          desired,
          network,
          phase,
          stage,
          attempt: failures,
          generation,
          lastFailure,
          retryAt,
        }),
      ),
    );
  const signal = (value: Signal) => Queue.offer(signals, value).pipe(Effect.asVoid);
  yield* connectivity.changes.pipe(
    Stream.runForEach((value) =>
      SubscriptionRef.set(networkStatus, value).pipe(Effect.andThen(signal("network"))),
    ),
    Effect.forkScoped,
  );
  yield* wakeups.changes.pipe(
    Stream.runForEach(() => signal("wakeup")),
    Effect.forkScoped,
  );
  const waitSignal = Queue.take(signals);
  // Unpublish the session before closing its RPC scope. Otherwise the client
  // can interrupt mounted shell and chat streams while it is still current.
  const clearSession = Effect.all(
    [SubscriptionRef.set(session, Option.none()), SubscriptionRef.set(prepared, Option.none())],
    { discard: true },
  );
  const runAttempt = Effect.scoped(
    Effect.gen(function* () {
      const establishing = Effect.gen(function* () {
        yield* setState("connecting", "preparing");
        const target = yield* source.load.pipe(
          Effect.timeout("15 seconds"),
          Effect.mapError((error) =>
            isConnectionError(error)
              ? error
              : new ConnectionError({ message: "Server preparation timed out." }),
          ),
        );
        yield* SubscriptionRef.set(prepared, Option.some(target));
        yield* setState("connecting", "opening");
        const active = yield* factory.connect(target).pipe(
          Effect.timeout("15 seconds"),
          Effect.mapError((error) =>
            isConnectionError(error)
              ? error
              : new ConnectionError({ message: "Server connection timed out." }),
          ),
        );
        yield* setState("connecting", "synchronizing");
        yield* active.ready.pipe(
          Effect.timeout("75 seconds"),
          Effect.mapError((error) =>
            isConnectionError(error)
              ? error
              : new ConnectionError({ message: "Server synchronization timed out." }),
          ),
        );
        return Option.some(active);
      });
      const canceled = Effect.gen(function* () {
        while (true) {
          const next = yield* waitSignal;
          if (next === "disconnect" || !desired) return Option.none<RpcSession>();
        }
      });
      const established = yield* Effect.raceFirst(establishing, canceled);
      if (Option.isNone(established)) return;
      const active = established.value;
      generation += 1;
      yield* SubscriptionRef.set(session, Option.some(active));
      yield* setState("connected");
      const openedAt = yield* Clock.currentTimeMillis;
      const loss = Effect.gen(function* () {
        while (true) {
          const next = yield* waitSignal;
          if (next === "disconnect" || !desired) return;
          // Foreground/network/retry signals probe a healthy socket rather than replacing it.
          yield* active.probe.pipe(
            Effect.timeout("3 seconds"),
            Effect.mapError((error) =>
              isConnectionError(error)
                ? error
                : new ConnectionError({ message: "Server probe timed out." }),
            ),
          );
        }
      });
      return yield* Effect.raceFirst(active.closed, loss).pipe(
        Effect.onExit(() =>
          Clock.currentTimeMillis.pipe(
            Effect.map((now) => {
              if (now - openedAt >= 30_000) failures = 0;
            }),
          ),
        ),
      );
    }).pipe(Effect.ensuring(clearSession)),
  );
  const loop = Effect.gen(function* () {
    while (true) {
      if (!desired) {
        yield* setState("available");
        yield* waitSignal;
        continue;
      }
      const outcome = yield* Effect.exit(runAttempt);
      if (!desired) continue;
      if (Exit.isSuccess(outcome)) continue;
      const error = outcome.cause.reasons.find((reason) => reason._tag === "Fail");
      lastFailure =
        error !== undefined && isConnectionError(error.error)
          ? error.error
          : new ConnectionError({ message: "Could not connect to server." });
      failures += 1;
      if (lastFailure.blocked || (yield* SubscriptionRef.get(networkStatus)) === "offline") {
        yield* setState(lastFailure.blocked ? "blocked" : "offline");
        yield* waitSignal;
      } else {
        const delay = retryDelayMs(failures - 1, yield* Random.next);
        yield* setState("retrying", null, (yield* Clock.currentTimeMillis) + delay);
        yield* waitSignal.pipe(
          Effect.timeoutOrElse({ duration: delay, orElse: () => Effect.void }),
        );
      }
    }
  });
  yield* loop.pipe(Effect.forkScoped);
  const owner = SessionOwner.of({ state, session, prepared });
  return ServerConnection.of({
    ...owner,
    networkStatus,
    connect: Effect.sync(() => {
      desired = true;
    }).pipe(Effect.andThen(signal("connect"))),
    disconnect: Effect.sync(() => {
      desired = false;
    }).pipe(Effect.andThen(signal("disconnect"))),
    retryNow: Effect.fn("ServerConnection.retryNow")(() => signal("retry")),
    run: Effect.fn("ServerConnection.run")(<A, E, R>(effect: Effect.Effect<A, E, R>) =>
      Effect.provideService(effect, SessionOwner, owner),
    ),
    runStream: (stream) => Stream.provideService(stream, SessionOwner, owner),
  });
});
export const layer = Layer.effect(ServerConnection, make);
