import {
  ConnectionError,
  ConnectionWakeups,
  Connectivity,
  CurrentServerSource,
  type NetworkStatus,
  type ServerTarget,
} from "@t3tools/client-runtime/single-server/connection";
import { RpcRequestObserver } from "@t3tools/client-runtime/single-server/rpc";
import {
  CLIENT_CAPABILITIES_QUERY_PARAM,
  ORCHESTRATION_PROTOCOL_QUERY_PARAM,
  ORCHESTRATION_PROTOCOL_VERSION,
  SETTINGS_SECRET_REFERENCES_CAPABILITY,
  ServerInfo,
} from "@t3tools/contracts/single-server";
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Queue from "effect/Queue";
import * as Schema from "effect/Schema";
import * as Stream from "effect/Stream";
import * as SubscriptionRef from "effect/SubscriptionRef";
import { HttpClient, HttpClientRequest } from "effect/http";
import { acknowledgeRpcRequest, trackRpcRequestSent } from "../rpc/requestLatencyState";
let requestSequence = 0;

export function currentServerTarget(
  location: Pick<Location, "origin"> = window.location,
): ServerTarget {
  const http = new URL(location.origin);
  if (http.protocol !== "http:" && http.protocol !== "https:")
    throw new Error("The server requires an HTTP origin.");
  const socket = new URL("/ws", http);
  socket.protocol = http.protocol === "https:" ? "wss:" : "ws:";
  socket.searchParams.set(
    ORCHESTRATION_PROTOCOL_QUERY_PARAM,
    String(ORCHESTRATION_PROTOCOL_VERSION),
  );
  socket.searchParams.set(CLIENT_CAPABILITIES_QUERY_PARAM, SETTINGS_SECRET_REFERENCES_CAPABILITY);
  return { httpUrl: http.origin, socketUrl: socket.href, label: http.host };
}
export class ServerMetadata extends Context.Service<
  ServerMetadata,
  { readonly descriptor: SubscriptionRef.SubscriptionRef<ServerInfo | null> }
>()("@t3tools/web/connection/platform/ServerMetadata") {}
export const fetchServerDescriptor = Effect.fn("CurrentOrigin.fetchDescriptor")(function* (
  httpUrl: string,
) {
  const client = yield* HttpClient.HttpClient;
  const response = yield* client.execute(
    HttpClientRequest.get(new URL("/.well-known/t3/environment", httpUrl)),
  );
  if (response.status !== 200)
    return yield* new ConnectionError({
      message: `The server descriptor could not be read (${response.status}).`,
    });
  return yield* response.json.pipe(
    Effect.flatMap(Schema.decodeUnknownEffect(ServerInfo)),
    Effect.timeout("15 seconds"),
    Effect.mapError((cause) => new ConnectionError({ message: String(cause) })),
  );
});
const isConnectionError = Schema.is(ConnectionError);
const sourceLayer = Layer.effectContext(
  Effect.gen(function* () {
    const descriptor = yield* SubscriptionRef.make<ServerInfo | null>(null);
    const client = yield* HttpClient.HttpClient;
    return Context.make(ServerMetadata, { descriptor }).pipe(
      Context.add(CurrentServerSource, {
        load: Effect.gen(function* () {
          const target = yield* Effect.try({
            try: () => currentServerTarget(),
            catch: (cause) => new ConnectionError({ message: String(cause), blocked: true }),
          });
          const info = yield* fetchServerDescriptor(target.httpUrl).pipe(
            Effect.provideService(HttpClient.HttpClient, client),
            Effect.timeout("20 seconds"),
            Effect.mapError((cause) =>
              isConnectionError(cause) ? cause : new ConnectionError({ message: String(cause) }),
            ),
          );
          yield* SubscriptionRef.set(descriptor, info);
          if ((info.orchestrationProtocolVersion ?? 1) !== ORCHESTRATION_PROTOCOL_VERSION)
            return yield* new ConnectionError({
              message:
                "The server uses a different orchestration protocol. Update it before connecting.",
              blocked: true,
            });
          return { ...target, label: info.label, descriptor: info };
        }),
      }),
    );
  }),
);

const networkChanges = Stream.callback<NetworkStatus>((queue) =>
  Effect.acquireRelease(
    Effect.sync(() => {
      const online = () => Queue.offerUnsafe(queue, "online");
      const offline = () => Queue.offerUnsafe(queue, "offline");
      window.addEventListener("online", online);
      window.addEventListener("offline", offline);
      return { online, offline };
    }),
    ({ online, offline }) =>
      Effect.sync(() => {
        window.removeEventListener("online", online);
        window.removeEventListener("offline", offline);
      }),
  ).pipe(Effect.asVoid),
);
const wakeups = Stream.callback<unknown>((queue) =>
  Effect.acquireRelease(
    Effect.sync(() => {
      const active = () => {
        if (document.visibilityState === "visible") Queue.offerUnsafe(queue, undefined);
      };
      const connection = (navigator as Navigator & { connection?: EventTarget & { type?: string } })
        .connection;
      let previousPath = connection?.type;
      const pathChanged = () => {
        if (connection?.type === undefined || connection.type === previousPath) return;
        previousPath = connection.type;
        active();
      };
      window.addEventListener("focus", active);
      document.addEventListener("visibilitychange", active);
      connection?.addEventListener("change", pathChanged);
      return { active, connection, pathChanged };
    }),
    ({ active, connection, pathChanged }) =>
      Effect.sync(() => {
        window.removeEventListener("focus", active);
        document.removeEventListener("visibilitychange", active);
        connection?.removeEventListener("change", pathChanged);
      }),
  ).pipe(Effect.asVoid),
);
export const layer = Layer.mergeAll(
  sourceLayer,
  Layer.succeed(RpcRequestObserver, {
    observe: Effect.fn("RpcRequestObserver.observe")(({ method }: { readonly method: string }) =>
      Effect.sync(() => {
        const id = `server:${++requestSequence}`;
        trackRpcRequestSent(id, method);
        return Effect.sync(() => acknowledgeRpcRequest(id));
      }),
    ),
  }),
  Layer.succeed(Connectivity, {
    status: Effect.sync(() => (navigator.onLine ? ("online" as const) : ("offline" as const))),
    changes: networkChanges,
  }),
  Layer.succeed(ConnectionWakeups, { changes: wakeups }),
);
