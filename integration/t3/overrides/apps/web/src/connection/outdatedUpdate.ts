import { ServerConnection } from "@t3tools/client-runtime/single-server/connection";
import {
  ORCHESTRATION_PROTOCOL_VERSION,
  WS_METHODS,
  WsRpcGroup,
  type ServerSelfUpdateInput,
  type ServerSelfUpdateResult,
} from "@t3tools/contracts/single-server";
import * as Cause from "effect/Cause";
import * as Effect from "effect/Effect";
import * as Exit from "effect/Exit";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as Ref from "effect/Ref";
import * as Schedule from "effect/Schedule";
import * as Schema from "effect/Schema";
import * as Stream from "effect/Stream";
import * as RpcClient from "effect/rpc/RpcClient";
import * as RpcSerialization from "effect/rpc/RpcSerialization";
import * as Socket from "effect/socket/Socket";
import { currentServerTarget, fetchServerDescriptor } from "./platform";

export class OutdatedServerUpdateError extends Schema.TaggedError<
  OutdatedServerUpdateError,
  { readonly brand: unique symbol }
>()("OutdatedServerUpdateError", { message: Schema.String }) {}

function isHandoffLoss(cause: Cause.Cause<unknown>): boolean {
  return (
    Cause.hasInterruptsOnly(cause) ||
    (cause.reasons.length > 0 &&
      cause.reasons.every((reason) => {
        if (
          reason._tag !== "Fail" ||
          typeof reason.error !== "object" ||
          reason.error === null ||
          !("reason" in reason.error)
        )
          return false;
        const detail = reason.error.reason;
        return (
          typeof detail === "object" &&
          detail !== null &&
          "_tag" in detail &&
          ["SocketReadError", "SocketWriteError", "SocketCloseError"].includes(String(detail._tag))
        );
      }))
  );
}
export const updateOutdatedCurrentServer = Effect.fn("CurrentOrigin.updateOutdatedServer")(
  function* (
    input: ServerSelfUpdateInput,
    onStage: (stage: "downloading" | "installing" | "resuming") => Effect.Effect<void>,
  ) {
    const connection = yield* ServerConnection;
    const target = currentServerTarget();
    const descriptor = yield* fetchServerDescriptor(target.httpUrl);
    const compatible = (info: typeof descriptor) =>
      (info.orchestrationProtocolVersion ?? 1) === ORCHESTRATION_PROTOCOL_VERSION;
    if (compatible(descriptor)) {
      yield* connection.retryNow();
      return { targetVersion: descriptor.serverVersion };
    }
    const capability = descriptor.capabilities.serverSelfUpdate;
    if (
      capability === undefined ||
      (capability === "desktop-managed" && descriptor.capabilities.desktopAppUpdate !== true)
    )
      return yield* new OutdatedServerUpdateError({
        message: "This server cannot update itself; update its installation manually.",
      });
    const result = yield* Effect.scoped(
      Effect.gen(function* () {
        const constructor = yield* Socket.WebSocketConstructor;
        const protocol = yield* Layer.build(
          Layer.effect(
            RpcClient.Protocol,
            RpcClient.makeProtocolSocket({
              pingTimeout: "15 seconds",
              retryTransientErrors: false,
              retryPolicy: Schedule.recurs(0),
            }),
          ).pipe(
            Layer.provide(
              Layer.mergeAll(
                Socket.layerWebSocket(target.socketUrl, { openTimeout: "15 seconds" }).pipe(
                  Layer.provide(Layer.succeed(Socket.WebSocketConstructor, constructor)),
                ),
                RpcSerialization.layerJson,
              ),
            ),
          ),
        );
        const client = yield* RpcClient.make(WsRpcGroup).pipe(Effect.provide(protocol));
        let update: ServerSelfUpdateResult;
        if (descriptor.capabilities.serverSelfUpdateProgress === true) {
          const terminal = yield* Ref.make(Option.none<ServerSelfUpdateResult>());
          let progress = false;
          const exit = yield* client[WS_METHODS.serverUpdateServerWithProgress](input).pipe(
            Stream.runForEach((event) =>
              event.type === "complete"
                ? Ref.set(terminal, Option.some(event.result))
                : Effect.sync(() => {
                    progress = true;
                  }).pipe(Effect.andThen(onStage(event.stage))),
            ),
            Effect.exit,
          );
          const completed = yield* Ref.get(terminal);
          if (Option.isSome(completed) && (Exit.isSuccess(exit) || isHandoffLoss(exit.cause)))
            update = completed.value;
          else if (
            Exit.isFailure(exit) &&
            isHandoffLoss(exit.cause) &&
            progress &&
            (capability === "boot-service" || capability === "respawn")
          )
            update = { targetVersion: input.targetVersion, method: capability };
          else if (Exit.isFailure(exit)) return yield* Effect.failCause(exit.cause);
          else
            return yield* new OutdatedServerUpdateError({
              message: "The server update ended before accepting the restart.",
            });
        } else {
          const updating = client[WS_METHODS.serverUpdateServer](input);
          update = yield* capability === "boot-service" || capability === "respawn"
            ? Effect.catchCauseIf(updating, isHandoffLoss, () =>
                Effect.succeed({
                  targetVersion: input.targetVersion,
                  method: capability,
                }),
              )
            : updating;
        }
        if (update.method === "desktop-app" && update.desktopUpdateToken !== undefined)
          yield* Effect.catchCauseIf(
            client[WS_METHODS.serverCommitDesktopUpdate]({
              requestId: update.desktopUpdateToken,
            }),
            isHandoffLoss,
            () => Effect.void,
          );
        return update;
      }),
    );
    yield* onStage("resuming");
    const resumed = yield* fetchServerDescriptor(target.httpUrl).pipe(
      Effect.filterOrFail(
        (info) => compatible(info),
        () => new OutdatedServerUpdateError({ message: "The server is not ready." }),
      ),
      Effect.option,
      Effect.repeat({
        schedule: Schedule.spaced("1 second"),
        until: (value) => Option.exists(value, compatible),
      }),
      Effect.timeoutOption("4 minutes"),
      Effect.map(Option.flatten),
    );
    if (Option.isNone(resumed))
      return yield* new OutdatedServerUpdateError({
        message: "The server did not return on a compatible version.",
      });
    yield* connection.retryNow();
    return { ...result, targetVersion: resumed.value.serverVersion };
  },
);
