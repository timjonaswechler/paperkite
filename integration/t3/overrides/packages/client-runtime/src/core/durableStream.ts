import * as Cause from "effect/Cause";
import * as Duration from "effect/Duration";
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";
import * as Schema from "effect/Schema";
import * as Stream from "effect/Stream";
import * as SubscriptionRef from "effect/SubscriptionRef";
import { RpcClientError } from "effect/rpc";
const isRpcClientError = Schema.is(RpcClientError.RpcClientError);
const STREAM_FAILURE_RETRY_DELAY = Duration.seconds(1);
export const subscriptionRetryDelay = (base: Duration.Input, retries: number) =>
  Duration.millis(Math.min(Duration.toMillis(base) * 2 ** retries, 30_000));
export interface SubscriptionOptions<Error> {
  readonly onDefect?: (cause: Cause.Cause<Error>) => Effect.Effect<void>;
  readonly onExpectedFailure?: (cause: Cause.Cause<Error>) => Effect.Effect<void>;
  readonly retryExpectedFailureAfter?: Duration.Input;
  readonly resubscribe?: Stream.Stream<unknown>;
}
export function followSessionStream<Session, Input, Value, Error, A>(
  sessionsRef: SubscriptionRef.SubscriptionRef<Option.Option<Session>>,
  makeInput: (session: Session) => Effect.Effect<Input>,
  open: (session: Session, input: Input) => Stream.Stream<Value, Error>,
  mapStream: (
    session: Session,
    input: Input,
    stream: Stream.Stream<Value, Error>,
  ) => Stream.Stream<A, Error>,
  observe: (session: Session, input: Input) => Effect.Effect<Effect.Effect<void>>,
  isAuthorizationFailure: (cause: Cause.Cause<unknown>) => boolean,
  finite: boolean,
  options?: SubscriptionOptions<Error>,
): Stream.Stream<A, Error> {
  return Stream.suspend(() => {
    const sessionChanges = SubscriptionRef.changes(sessionsRef);
    const sessions =
      options?.resubscribe === undefined
        ? sessionChanges
        : Stream.merge(
            sessionChanges,
            options.resubscribe.pipe(Stream.mapEffect(() => SubscriptionRef.get(sessionsRef))),
          );
    return sessions.pipe(
      Stream.switchMap(
        Option.match({
          onNone: () => Stream.empty,
          onSome: (session) => {
            const method = (input: Input) => open(session, input);
            let expectedFailureRetries = 0;
            // Not reset by a first value: a stream can emit before every chunk failure.
            let streamFailureRetries = 0;
            const subscribeToSession = (): Stream.Stream<A, Error> =>
              Stream.suspend(() =>
                Stream.unwrap(
                  Effect.gen(function* () {
                    const input = yield* makeInput(session);
                    const completeObservation = yield* observe(session, input);
                    const stream = mapStream(
                      session,
                      input,
                      Stream.suspend(() => method(input)),
                    ).pipe(
                      Stream.onFirst(() =>
                        Effect.sync(() => {
                          expectedFailureRetries = 0;
                        }),
                      ),
                    );
                    return stream.pipe(Stream.ensuring(completeObservation));
                  }),
                ).pipe(
                  Stream.tapCause((cause) =>
                    options?.onDefect !== undefined &&
                    cause.reasons.some(
                      (reason) =>
                        reason._tag === "Die" ||
                        (reason._tag === "Fail" &&
                          isRpcClientError(reason.error) &&
                          reason.error.reason._tag === "RpcClientDefect"),
                    )
                      ? options.onDefect(cause)
                      : Effect.void,
                  ),
                  Stream.catchCause((cause) => {
                    const retryAfter = (base: Duration.Input, retries: number) =>
                      Stream.fromEffect(Effect.sleep(subscriptionRetryDelay(base, retries))).pipe(
                        Stream.drain,
                        Stream.concat(subscribeToSession()),
                      );
                    const hasOnlyExpectedFailures =
                      cause.reasons.length > 0 &&
                      cause.reasons.every((reason) => reason._tag === "Fail");
                    const isTransportFailure =
                      hasOnlyExpectedFailures &&
                      cause.reasons.every(
                        (reason) => reason._tag === "Fail" && isRpcClientError(reason.error),
                      );
                    // The RPC client dies with a SchemaError when one stream chunk fails to
                    // decode, ending only that request while the socket stays open. A caller
                    // with `onDefect` owns its defect recovery.
                    const isChunkDecodeDefect =
                      options?.onDefect === undefined &&
                      cause.reasons.length > 0 &&
                      cause.reasons.every(
                        (reason) => reason._tag === "Die" && Schema.isSchemaError(reason.defect),
                      );
                    // Both end one stream while the session can stay healthy, so nothing else
                    // would replace it. A dead session is replaced by the supervisor, which
                    // interrupts this retry through switchMap. A finite search must settle
                    // rather than restart, so it keeps waiting for the next session.
                    const resubscribesOnSameSession = !finite;
                    if (isTransportFailure && !resubscribesOnSameSession) {
                      return Stream.fromEffect(
                        Effect.logWarning(
                          "Durable RPC subscription lost its transport; waiting for the next session.",
                          {
                            cause: Cause.pretty(cause),
                          },
                        ),
                      ).pipe(Stream.drain);
                    }
                    if (resubscribesOnSameSession && (isTransportFailure || isChunkDecodeDefect)) {
                      return Stream.fromEffect(
                        Effect.logWarning("Durable RPC subscription stream ended; resubscribing.", {
                          cause: Cause.pretty(cause),
                        }),
                      ).pipe(
                        Stream.drain,
                        Stream.concat(
                          retryAfter(
                            options?.retryExpectedFailureAfter ?? STREAM_FAILURE_RETRY_DELAY,
                            streamFailureRetries++,
                          ),
                        ),
                      );
                    }
                    if (hasOnlyExpectedFailures && options?.onExpectedFailure !== undefined) {
                      const handled = Stream.fromEffect(options.onExpectedFailure(cause)).pipe(
                        Stream.drain,
                      );
                      if (
                        options.retryExpectedFailureAfter === undefined ||
                        isAuthorizationFailure(cause)
                      ) {
                        return handled;
                      }
                      return handled.pipe(
                        Stream.concat(
                          retryAfter(options.retryExpectedFailureAfter, expectedFailureRetries++),
                        ),
                      );
                    }
                    // A reported defect parks until the next session or resubscribe. Failing would
                    // end the whole subscription, so a mounted screen never syncs again.
                    if (options?.onDefect !== undefined && Cause.hasDies(cause)) {
                      return Stream.empty;
                    }
                    return Stream.failCause(cause);
                  }),
                ),
              );
            return subscribeToSession();
          },
        }),
      ),
    );
  });
}
