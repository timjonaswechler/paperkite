import { WS_METHODS } from "@t3tools/contracts";
import {
  WsRpcGroup,
  type ServerConfig,
  type ServerConfigStreamEvent,
} from "@t3tools/contracts/single-server";
import * as Cause from "effect/Cause";
import * as Clock from "effect/Clock";
import { recordServerClock } from "./clock.ts";
import * as Context from "effect/Context";
import * as Deferred from "effect/Deferred";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as PubSub from "effect/PubSub";
import * as Ref from "effect/Ref";

import type * as Scope from "effect/Scope";
import * as Stream from "effect/Stream";
import * as RpcClient from "effect/rpc/RpcClient";
import * as RpcClientError from "effect/rpc/RpcClientError";
import * as Socket from "effect/socket/Socket";
import * as Equal from "effect/Equal";
import { openSocket } from "../core/socketSession.ts";
import {
  applyServerConfigProjection,
  type ServerConfigProjection,
  withoutEnvironmentThemes,
} from "../core/serverConfigProjection.ts";
import { ConnectionError, type PreparedConnection } from "./model.ts";

export const makeProtocolClient = RpcClient.make(WsRpcGroup);
export type ProtocolClient = Effect.Success<typeof makeProtocolClient>;
type ConfigInput = Parameters<ProtocolClient[typeof WS_METHODS.subscribeServerConfig]>[0];
type ConfigFailure = Stream.Error<
  ReturnType<ProtocolClient[typeof WS_METHODS.subscribeServerConfig]>
>;
export interface RpcSession {
  readonly client: ProtocolClient;
  readonly initialConfig: Effect.Effect<ServerConfig, ConnectionError>;
  readonly subscribeServerConfig: (
    input?: ConfigInput,
  ) => Stream.Stream<ServerConfigStreamEvent, ConfigFailure | RpcClientError.RpcClientError>;
  readonly ready: Effect.Effect<void, ConnectionError>;
  readonly probe: Effect.Effect<void, ConnectionError>;
  readonly inboundFrames: Effect.Effect<number>;
  readonly closed: Effect.Effect<never, ConnectionError>;
}
export class RpcSessionFactory extends Context.Service<
  RpcSessionFactory,
  {
    readonly connect: (
      connection: PreparedConnection,
    ) => Effect.Effect<RpcSession, ConnectionError, Scope.Scope>;
  }
>()("@t3tools/client-runtime/single-server/session/RpcSessionFactory") {}
export interface RpcSessionOptions {
  readonly environmentThemes?: boolean;
  readonly usageLimitSources?: boolean;
  readonly usageLimitsCommand?: boolean;
  readonly providerCatalogsOnDemand?: boolean;
  readonly providerCatalogDigests?: boolean;
  readonly providerStatusDeltas?: boolean;
}
const connectionFailure = (error: unknown) =>
  new ConnectionError({
    message: error instanceof Error ? error.message : "Server connection was lost.",
  });
export const make = Effect.fn("ServerRpcSession.make")((options: RpcSessionOptions = {}) =>
  Effect.gen(function* () {
    const constructor = yield* Socket.WebSocketConstructor;
    return RpcSessionFactory.of({
      connect: Effect.fn("ServerRpcSession.connect")(function* (connection: PreparedConnection) {
        const socket = yield* openSocket(
          connection.socketUrl,
          makeProtocolClient,
          () => new ConnectionError({ message: `${connection.label} disconnected.` }),
          () => {},
          constructor,
        );
        const client = socket.client;
        const initial = yield* Deferred.make<ServerConfig, ConnectionError>();
        const closed = yield* Deferred.make<never, ConnectionError>();
        const updates = yield* PubSub.sliding<{
          readonly event: ServerConfigStreamEvent;
          readonly projection: ServerConfigProjection<ServerConfig>;
          readonly revision: number;
        }>(64);
        const held = yield* Ref.make(
          Option.none<{
            readonly projection: ServerConfigProjection<ServerConfig>;
            readonly revision: number;
          }>(),
        );
        const input: ConfigInput = { ...options };
        let closing = false;
        const requestedAtMs = yield* Clock.currentTimeMillis;
        const fail = (error: ConnectionError) =>
          Effect.all([Deferred.fail(initial, error), Deferred.fail(closed, error)]).pipe(
            Effect.asVoid,
          );
        yield* client[WS_METHODS.subscribeServerConfig]({
          ...input,
          workspaceSnapshotsOnDemand: true,
        }).pipe(
          Stream.runForEach((event) =>
            Effect.gen(function* () {
              const previous = yield* Ref.get(held);
              const projection = applyServerConfigProjection(
                Option.map(previous, (value) => value.projection),
                event,
              );
              if (Option.isNone(projection)) return;
              const revision = Option.isSome(previous) ? previous.value.revision + 1 : 1;
              yield* Ref.set(held, Option.some({ projection: projection.value, revision }));
              yield* PubSub.publish(updates, { event, projection: projection.value, revision });
              if (event.type === "snapshot") {
                if (!Deferred.isDoneUnsafe(initial))
                  recordServerClock({
                    serverTimeMs:
                      event.config.serverTime === undefined
                        ? undefined
                        : Date.parse(event.config.serverTime),
                    requestedAtMs,
                    receivedAtMs: yield* Clock.currentTimeMillis,
                  });
                yield* Deferred.succeed(initial, event.config);
              }
            }),
          ),
          Effect.catchCause((cause) =>
            Cause.hasInterruptsOnly(cause)
              ? Effect.interrupt
              : fail(
                  new ConnectionError({
                    message: "Server configuration could not be read.",
                    blocked: !Deferred.isDoneUnsafe(initial) && Cause.hasDies(cause),
                  }),
                ),
          ),
          Effect.andThen(
            fail(new ConnectionError({ message: "Server configuration subscription ended." })),
          ),
          Effect.onExit((exit) =>
            !closing && exit._tag === "Failure" && Cause.hasInterruptsOnly(exit.cause)
              ? fail(new ConnectionError({ message: "Server configuration subscription ended." }))
              : Effect.void,
          ),
          Effect.forkScoped,
        );
        yield* Effect.addFinalizer(() =>
          Effect.sync(() => {
            closing = true;
          }),
        );
        yield* socket.disconnected.pipe(
          Effect.catch((error) => fail(error)),
          Effect.forkScoped,
        );
        const ready = Deferred.await(initial);
        const replay = (
          projection: ServerConfigProjection<ServerConfig>,
        ): ReadonlyArray<ServerConfigStreamEvent> => [
          { version: 1, type: "snapshot", config: withoutEnvironmentThemes(projection.config) },
          ...(projection.config.environmentThemes === undefined
            ? []
            : [
                {
                  version: 1 as const,
                  type: "environmentThemesUpdated" as const,
                  payload: { themes: projection.config.environmentThemes },
                },
              ]),
          ...(projection.config.usageLimitSources === undefined
            ? []
            : [
                {
                  version: 1 as const,
                  type: "usageLimitSourcesUpdated" as const,
                  payload: { sources: projection.config.usageLimitSources },
                },
              ]),
        ];
        const subscribeServerConfig = (requested: ConfigInput = input) =>
          Stream.unwrap(
            Effect.gen(function* () {
              yield* ready;
              if (!Equal.equals(requested, input))
                return client[WS_METHODS.subscribeServerConfig]({
                  ...requested,
                  workspaceSnapshotsOnDemand: true,
                }).pipe(Stream.mapError(connectionFailure));
              // Subscribe before reading the revision; buffered events at/before it are filtered out.
              const queue = yield* PubSub.subscribe(updates);
              const current = yield* Ref.get(held).pipe(Effect.map(Option.getOrThrow));
              const live = Stream.fromSubscription(queue).pipe(
                Stream.filter((item) => item.revision > current.revision),
                Stream.mapAccum(
                  () => current.revision,
                  (revision, item) => [
                    item.revision,
                    item.revision === revision + 1 ? [item.event] : replay(item.projection),
                  ],
                ),
              );
              return Stream.concat(
                Stream.fromIterable(replay(current.projection)),
                Stream.merge(live, Stream.fromEffect(Deferred.await(closed)).pipe(Stream.drain), {
                  haltStrategy: "either",
                }),
              );
            }),
          ).pipe(
            Stream.mapError(
              (cause) =>
                new RpcClientError.RpcClientError({
                  reason: new RpcClientError.RpcClientDefect({ message: cause.message, cause }),
                }),
            ),
          );
        return {
          client,
          initialConfig: ready,
          subscribeServerConfig,
          ready: Effect.asVoid(ready),
          probe: ready.pipe(
            Effect.andThen(
              Effect.gen(function* () {
                const requestedAtMs = yield* Clock.currentTimeMillis;
                const result = yield* client[WS_METHODS.serverProbe]({});
                if (result.serverTime !== undefined)
                  recordServerClock({
                    serverTimeMs: Date.parse(result.serverTime),
                    requestedAtMs,
                    receivedAtMs: yield* Clock.currentTimeMillis,
                  });
              }),
            ),
            Effect.mapError(connectionFailure),
          ),
          inboundFrames: socket.inboundFrames,
          closed: Deferred.await(closed),
        } satisfies RpcSession;
      }),
    });
  }),
);
export const sessionLayer = (options?: RpcSessionOptions) =>
  Layer.effect(RpcSessionFactory, make(options));
