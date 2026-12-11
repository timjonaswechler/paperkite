import {
  joinSocketFrameParts,
  SOCKET_FRAME_PARTS_QUERY_PARAM,
} from "@t3tools/shared/socketFrameParts";
import * as Deferred from "effect/Deferred";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Schedule from "effect/Schedule";
import * as Socket from "effect/socket/Socket";
import type * as Scope from "effect/Scope";
import * as RpcClient from "effect/rpc/RpcClient";
import * as RpcSerialization from "effect/rpc/RpcSerialization";
const SOCKET_OPEN_TIMEOUT = "15 seconds";

/** A single-attempt socket: only the connection supervisor is allowed to retry. */
export const openSocket = Effect.fn("SocketSession.open")(function* <Client, Error>(
  url: string,
  makeClient: Effect.Effect<Client, never, RpcClient.Protocol | Scope.Scope>,
  socketFailure: () => Error,
  onPingTimeout: () => void,
  webSocketConstructor: Socket.WebSocketConstructor["Service"],
  onOpen: () => void = () => {},
) {
  const connected = yield* Deferred.make<void>();
  const disconnected = yield* Deferred.make<never, Error>();
  const hooks = RpcClient.ConnectionHooks.of({
    onConnect: Deferred.succeed(connected, undefined).pipe(
      Effect.tap(() => Effect.sync(onOpen)),
      Effect.asVoid,
    ),
    onDisconnect: Effect.suspend(() => Deferred.fail(disconnected, socketFailure())).pipe(
      Effect.asVoid,
    ),
  });
  // The protocol never reopens its socket, so every frame counted here came
  // from this session's one socket.
  let inboundFrames = 0;
  const countingWebSocketConstructor: typeof webSocketConstructor = (url, options) => {
    const socket = webSocketConstructor(url, options);
    socket.addEventListener("message", () => {
      inboundFrames += 1;
    });
    return socket;
  };
  const socketUrl = new URL(url);
  socketUrl.searchParams.set(SOCKET_FRAME_PARTS_QUERY_PARAM, "1");
  const layerSocket = Layer.effect(
    Socket.Socket,
    Effect.map(Effect.service(Socket.Socket), joinSocketFrameParts),
  ).pipe(
    Layer.provide(
      Socket.layerWebSocket(socketUrl.toString(), {
        openTimeout: SOCKET_OPEN_TIMEOUT,
      }),
    ),
    Layer.provide(Layer.succeed(Socket.WebSocketConstructor, countingWebSocketConstructor)),
  );
  const layerProtocol = Layer.effect(
    RpcClient.Protocol,
    RpcClient.makeProtocolSocket({
      pingTimeout: "15 seconds",
      retryTransientErrors: false,
      retryPolicy: Schedule.recurs(0),
      // RpcClient runs this before it fails the open requests.
      onPingTimeout: Effect.sync(() => {
        onPingTimeout();
      }),
    }).pipe(
      // Teardown sends an interrupt per open stream, and a write to a closed
      // socket waits out the client's 1s interrupt timeout before reconnecting.
      // Requests still go through, so they fail with the protocol error.
      Effect.map((protocol) => ({
        ...protocol,
        send: (clientId, request, transferables) =>
          request._tag !== "Request" && Deferred.isDoneUnsafe(disconnected)
            ? Effect.void
            : protocol.send(clientId, request, transferables),
      })),
    ),
  ).pipe(
    Layer.provide(
      Layer.mergeAll(
        layerSocket,
        RpcSerialization.layerJson,
        Layer.succeed(RpcClient.ConnectionHooks, hooks),
      ),
    ),
  );
  const protocolContext = yield* Layer.build(layerProtocol).pipe(
    Effect.withSpan("server.websocket.connect"),
  );
  // Building the protocol only starts the socket; this span times the
  // handshake up to the first open, without making `connect` wait for it.
  yield* Deferred.await(connected).pipe(
    Effect.raceFirst(Deferred.await(disconnected)),
    Effect.withSpan("server.websocket.open"),
    Effect.ignore,
    Effect.forkScoped,
  );
  const protocolClient = yield* makeClient.pipe(Effect.provide(protocolContext));

  return {
    client: protocolClient,
    inboundFrames: Effect.sync(() => inboundFrames),
    disconnected: Deferred.await(disconnected),
  };
});
