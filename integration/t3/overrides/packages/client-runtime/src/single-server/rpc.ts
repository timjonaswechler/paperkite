import { ORCHESTRATION_V2_WS_METHODS, WS_METHODS } from "@t3tools/contracts";
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as Schema from "effect/Schema";
import * as Stream from "effect/Stream";
import * as SubscriptionRef from "effect/SubscriptionRef";
import { followSessionStream, type SubscriptionOptions } from "../core/durableStream.ts";
import { SessionOwner } from "./connection.ts";
import type { ProtocolClient, RpcSession } from "./session.ts";
export {
  sessionLayer,
  type RpcSession,
  type RpcSessionOptions,
  type ProtocolClient,
} from "./session.ts";
export type { SubscriptionOptions } from "../core/durableStream.ts";
export type RpcTag = keyof ProtocolClient & string;
export type RpcInput<Tag extends RpcTag> = Parameters<ProtocolClient[Tag]>[0];
export type RpcStreamTag = {
  [Tag in RpcTag]: [Stream.Success<ReturnType<ProtocolClient[Tag]>>] extends [never] ? never : Tag;
}[RpcTag];
export type RpcUnaryTag = Exclude<RpcTag, RpcStreamTag>;
export type RpcSubscriptionTag = Exclude<
  RpcStreamTag,
  typeof WS_METHODS.serverUpdateServerWithProgress
>;
export type RpcSuccess<Tag extends RpcUnaryTag> = Effect.Success<ReturnType<ProtocolClient[Tag]>>;
export type RpcFailure<Tag extends RpcUnaryTag> = Effect.Error<ReturnType<ProtocolClient[Tag]>>;
export type RpcStreamValue<Tag extends RpcStreamTag> = Stream.Success<
  ReturnType<ProtocolClient[Tag]>
>;
export type RpcStreamFailure<Tag extends RpcStreamTag> = Stream.Error<
  ReturnType<ProtocolClient[Tag]>
>;
export class RpcUnavailableError extends Schema.TaggedError<RpcUnavailableError>()(
  "ServerRpcUnavailableError",
  { message: Schema.String },
) {}
export class RpcRequestObserver extends Context.Reference<{
  readonly observe: (input: {
    readonly method: string;
    readonly input: unknown;
  }) => Effect.Effect<Effect.Effect<void>>;
}>("@t3tools/client-runtime/single-server/rpc/RpcRequestObserver", {
  defaultValue: () => ({ observe: () => Effect.succeed(Effect.void) }),
}) {}
export class RpcSubscriptionObserver extends Context.Reference<{
  readonly observe: (input: {
    readonly method: string;
    readonly input: unknown;
  }) => Effect.Effect<Effect.Effect<void>>;
}>("@t3tools/client-runtime/single-server/rpc/RpcSubscriptionObserver", {
  defaultValue: () => ({ observe: () => Effect.succeed(Effect.void) }),
}) {}
export const currentSession = Effect.fn("ServerRpc.currentSession")(function* () {
  const owner = yield* SessionOwner;
  const session = yield* SubscriptionRef.get(owner.session);
  return yield* Effect.fromOption(
    session,
    () => new RpcUnavailableError({ message: "Server is not connected." }),
  );
});
export const getInitialServerConfig = () =>
  currentSession().pipe(Effect.flatMap((session) => session.initialConfig));
export const requestInSession = <Tag extends RpcUnaryTag>(
  session: RpcSession,
  tag: Tag,
  input: RpcInput<Tag>,
) => {
  const method = session.client[tag] as (
    input: RpcInput<Tag>,
  ) => Effect.Effect<RpcSuccess<Tag>, RpcFailure<Tag>>;
  // Unary commands are deliberately never retried after transport replacement.
  return Effect.gen(function* () {
    const observer = yield* RpcRequestObserver;
    const complete = yield* observer.observe({ method: tag, input });
    return yield* method(input).pipe(Effect.ensuring(complete));
  }).pipe(Effect.withSpan("ServerRpc.request", { attributes: { "rpc.method": tag } }));
};
export const request = <Tag extends RpcUnaryTag>(tag: Tag, input: RpcInput<Tag>) =>
  currentSession().pipe(Effect.flatMap((session) => requestInSession(session, tag, input)));
function subscribeMapped<Tag extends RpcSubscriptionTag, A>(
  tag: Tag,
  makeInput: (session: RpcSession) => Effect.Effect<RpcInput<Tag>>,
  map: (
    session: RpcSession,
    input: RpcInput<Tag>,
    stream: Stream.Stream<RpcStreamValue<Tag>, RpcStreamFailure<Tag>>,
  ) => Stream.Stream<A, RpcStreamFailure<Tag>>,
  options?: SubscriptionOptions<RpcStreamFailure<Tag>>,
) {
  return Stream.unwrap(
    Effect.gen(function* () {
      const owner = yield* SessionOwner;
      const observer = yield* RpcSubscriptionObserver;
      return followSessionStream(
        owner.session,
        makeInput,
        (session, input) => {
          const method = (
            tag === WS_METHODS.subscribeServerConfig
              ? session.subscribeServerConfig
              : session.client[tag]
          ) as (input: RpcInput<Tag>) => Stream.Stream<RpcStreamValue<Tag>, RpcStreamFailure<Tag>>;
          return method(input);
        },
        map,
        (_session, input) => observer.observe({ method: tag, input }),
        () => false,
        tag === ORCHESTRATION_V2_WS_METHODS.searchThreadStream,
        options,
      );
    }),
  );
}
export const subscribeDynamic = <Tag extends RpcSubscriptionTag>(
  tag: Tag,
  makeInput: (session: RpcSession) => Effect.Effect<RpcInput<Tag>>,
  options?: SubscriptionOptions<RpcStreamFailure<Tag>>,
) => subscribeMapped(tag, makeInput, (_session, _input, stream) => stream, options);
export const subscribeDynamicWithSession = <Tag extends RpcSubscriptionTag>(
  tag: Tag,
  makeInput: (session: RpcSession) => Effect.Effect<RpcInput<Tag>>,
  options?: SubscriptionOptions<RpcStreamFailure<Tag>>,
) =>
  subscribeMapped(
    tag,
    makeInput,
    (session, _input, stream) => stream.pipe(Stream.map((value) => [session, value] as const)),
    options,
  );
export const subscribeDynamicWithInput = <Tag extends RpcSubscriptionTag>(
  tag: Tag,
  makeInput: (session: RpcSession) => Effect.Effect<RpcInput<Tag>>,
  options?: SubscriptionOptions<RpcStreamFailure<Tag>>,
) =>
  subscribeMapped(
    tag,
    makeInput,
    (_session, input, stream) => stream.pipe(Stream.map((value) => [input, value] as const)),
    options,
  );
export const subscribe = <Tag extends RpcSubscriptionTag>(tag: Tag, input: RpcInput<Tag>) =>
  subscribeDynamic(tag, () => Effect.succeed(input));
export function runStreamInSession<Tag extends RpcStreamTag>(
  session: RpcSession,
  tag: Tag,
  input: RpcInput<Tag>,
) {
  const method = session.client[tag] as (
    input: RpcInput<Tag>,
  ) => Stream.Stream<RpcStreamValue<Tag>, RpcStreamFailure<Tag>>;
  return method(input);
}
