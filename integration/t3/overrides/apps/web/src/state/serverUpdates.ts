import {
  errorI18nMessage,
  type MarkedText,
  markedTextEnglish,
  resolveMarkedText,
  thrownErrorMessage,
  withI18nMessage,
} from "@t3tools/client-runtime/errors";
import { ServerConnection } from "@t3tools/client-runtime/single-server/connection";
import {
  currentSession,
  request,
  requestInSession,
  type RpcInput,
  type RpcSession,
  runStreamInSession,
  subscribe,
  subscribeDynamicWithSession,
} from "@t3tools/client-runtime/single-server/rpc";
import {
  createAtomCommandScheduler,
  createCommand,
} from "@t3tools/client-runtime/single-server/state/runtime";
import {
  type DesktopUpdateChannel,
  type ServerConfig,
  type ServerLifecycleStreamReadyEvent,
  ServerSelfUpdateError,
  type ServerSelfUpdateProgressEvent,
  type ServerSelfUpdateResult,
  WS_METHODS,
} from "@t3tools/contracts/single-server";
import * as Cause from "effect/Cause";
import * as Deferred from "effect/Deferred";
import * as Duration from "effect/Duration";
import * as Effect from "effect/Effect";
import * as Exit from "effect/Exit";
import * as Fiber from "effect/Fiber";
import * as Option from "effect/Option";
import * as Ref from "effect/Ref";
import * as Schema from "effect/Schema";
import * as Stream from "effect/Stream";
import * as SubscriptionRef from "effect/SubscriptionRef";
import { Atom } from "effect/reactivity";
import { msg } from "gt-react";
import { updateOutdatedCurrentServer } from "../connection/outdatedUpdate";
import { connectionAtomRuntime } from "../connection/runtime";
import { m as mFallback, type MessageResolver as MFunctionType } from "../i18n/messages";
function isRpcClientError(error: unknown): error is { readonly reason: { readonly _tag: string } } {
  return (
    typeof error === "object" &&
    error !== null &&
    "reason" in error &&
    typeof error.reason === "object" &&
    error.reason !== null &&
    "_tag" in error.reason &&
    typeof error.reason._tag === "string"
  );
}

export type ServerUpdateStage = "downloading" | "installing" | "resuming";

export type ServerUpdateState =
  | { readonly status: "idle" }
  | {
      readonly status: "running";
      readonly stage: ServerUpdateStage;
      readonly fromVersion: string;
      readonly targetVersion: string;
      /** The service launcher's id for an accepted update, used to find its outcome later. */
      readonly updateId?: string;
    }
  | {
      readonly status: "failed";
      readonly stage: ServerUpdateStage;
      readonly fromVersion: string;
      readonly targetVersion: string;
      readonly message: string;
      /** `message` as marked text, so it follows the UI language; absent for plain error text. */
      readonly i18nMessage?: MarkedText;
    };

export type ServerUpdateTarget = RpcInput<typeof WS_METHODS.serverUpdateServer>;

const IDLE_SERVER_UPDATE_STATE: ServerUpdateState = { status: "idle" };
const serverUpdateStateAtom = Atom.make<ServerUpdateState>(IDLE_SERVER_UPDATE_STATE);

export class ServerUpdateResumeTimeoutError extends Schema.TaggedError<ServerUpdateResumeTimeoutError>()(
  "ServerUpdateResumeTimeoutError",
  {
    targetVersion: Schema.String,
  },
) {
  override get message(): string {
    return markedTextEnglish(this.i18nMessage);
  }

  get i18nMessage(): MarkedText {
    return [
      msg(
        "Could not confirm that the server resumed on t3@{version}. Reconnect to check the update outcome.",
        { version: this.targetVersion },
      ),
    ];
  }
}

export class ServerUpdateProgressIncompleteError extends Schema.TaggedError<ServerUpdateProgressIncompleteError>()(
  "ServerUpdateProgressIncompleteError",
  {
    targetVersion: Schema.String,
  },
) {
  override get message(): string {
    return markedTextEnglish(this.i18nMessage);
  }

  get i18nMessage(): MarkedText {
    return [
      msg("The t3@{version} update ended before the server accepted the restart.", {
        version: this.targetVersion,
      }),
    ];
  }
}

const DESKTOP_RESUMED_WITHOUT_UPDATE = msg(
  "The desktop app resumed without installing the prepared update.",
);

export class ServerUpdateTerminalError extends Schema.TaggedError<ServerUpdateTerminalError>()(
  "ServerUpdateTerminalError",
  {
    targetVersion: Schema.String,
    status: Schema.Literals(["committed", "rolled-back", "failed"]),
    reason: Schema.optional(Schema.String),
  },
) {
  override get message(): string {
    return this.reason ?? markedTextEnglish(this.statusText);
  }

  get i18nMessage(): MarkedText | undefined {
    return this.reason === undefined
      ? this.statusText
      : this.reason === DESKTOP_RESUMED_WITHOUT_UPDATE
        ? [DESKTOP_RESUMED_WITHOUT_UPDATE]
        : undefined;
  }

  private get statusText(): MarkedText {
    const version = this.targetVersion;
    switch (this.status) {
      case "committed":
        return [msg("The t3@{version} update committed.", { version })];
      case "rolled-back":
        return [msg("The t3@{version} update rolled-back.", { version })];
      case "failed":
        return [msg("The t3@{version} update failed.", { version })];
    }
  }
}

// Covers the service launcher's 30-minute trial deadline (PREPARED_TIMEOUT_MS)
// and a final restart of the previous version when the trial rolls back.
const SERVER_UPDATE_RESUME_TIMEOUT = Duration.minutes(32);
// A live host replays its ready on subscribe within a round trip; past this, update without a baseline.
const SERVER_UPDATE_ACCEPTING_READY_TIMEOUT = Duration.seconds(5);

function matchesServerUpdateReadyEvent(
  result: ServerSelfUpdateResult,
  event: ServerLifecycleStreamReadyEvent,
): boolean {
  return result.updateId === undefined
    ? event.payload.environment.serverVersion === result.targetVersion
    : event.payload.updateOutcome?.id === result.updateId;
}

/**
 * `acceptedAt` is the `ready.at` of the process that accepted the update. A launcher host
 * that comes back as any other process ends the wait, so validation can reject a missing
 * or foreign outcome instead of timing out.
 */
function matchesServerUpdateResumeEvent(
  result: ServerSelfUpdateResult,
  event: ServerLifecycleStreamReadyEvent,
  acceptedAt?: string,
): boolean {
  return (
    (result.method === "desktop-app" && result.desktopUpdateToken !== undefined) ||
    matchesServerUpdateReadyEvent(result, event) ||
    (result.updateId !== undefined && acceptedAt !== undefined && event.payload.at !== acceptedAt)
  );
}

function validateServerUpdateReadyEvent(
  result: ServerSelfUpdateResult,
  event: ServerLifecycleStreamReadyEvent,
): Effect.Effect<void, ServerUpdateTerminalError> {
  if (result.updateId === undefined) return Effect.void;
  const reported = event.payload.updateOutcome;
  const outcome = reported?.id === result.updateId ? reported : undefined;
  if (
    outcome?.status === "committed" &&
    outcome.targetVersion === result.targetVersion &&
    event.payload.environment.serverVersion === result.targetVersion
  ) {
    return Effect.void;
  }
  return Effect.fail(
    new ServerUpdateTerminalError({
      targetVersion: result.targetVersion,
      status: outcome?.status ?? "failed",
      reason:
        outcome?.reason ??
        "The service launcher resumed without committing the requested server version.",
    }),
  );
}

/**
 * The sleep before each nudge is the pacer: a connection that fails instantly
 * re-enters backoff immediately and would otherwise spin a tight retry loop.
 *
 * Callers fork this as a child of the update command so it is interrupted as
 * soon as the update settles, whether it succeeds, fails, or times out.
 */
function nudgeReconnectDuringUpdateRestart(input: {
  readonly stateChanges: Stream.Stream<
    {
      readonly phase: string;
    },
    unknown
  >;
  readonly retryNow: Effect.Effect<void>;
  readonly interval?: Duration.Duration;
}): Effect.Effect<void> {
  return input.stateChanges.pipe(
    Stream.filter((state) => state.phase === "retrying"),
    Stream.runForEach(() =>
      Effect.sleep(input.interval ?? Duration.seconds(1)).pipe(Effect.andThen(input.retryNow)),
    ),
    Effect.timeoutOption(SERVER_UPDATE_RESUME_TIMEOUT),
    Effect.ignore,
  );
}

function waitForNextServerReconnect<E>(
  stateChanges: Stream.Stream<{ readonly phase: string }, E>,
): Effect.Effect<void, E> {
  return stateChanges.pipe(
    Stream.dropWhile((state) => state.phase === "connected"),
    Stream.filter((state) => state.phase === "connected"),
    Stream.runHead,
    Effect.asVoid,
  );
}

const runDesktopCommitWithReconnectObserver = Effect.fn("runDesktopCommitWithReconnectObserver")(
  function* <EState, ECommit>(
    stateChanges: Stream.Stream<{ readonly phase: string }, EState>,
    commit: Effect.Effect<void, ECommit>,
  ) {
    const armed = yield* Deferred.make<void>();
    const reconnected = yield* Deferred.make<void>();
    const observer = yield* stateChanges.pipe(
      Stream.tap(() => Deferred.succeed(armed, undefined)),
      waitForNextServerReconnect,
      Effect.andThen(Deferred.succeed(reconnected, undefined)),
      Effect.forkChild,
    );
    yield* Deferred.await(armed);
    const commitExit = yield* commit.pipe(Effect.exit);
    if (Exit.isSuccess(commitExit)) {
      yield* Fiber.interrupt(observer);
      return;
    }
    if (!isLegacyUpdateHandoffLoss(commitExit.cause)) {
      yield* Fiber.interrupt(observer);
      return yield* Effect.failCause(commitExit.cause);
    }
    yield* Deferred.await(reconnected).pipe(Effect.timeout(SERVER_UPDATE_RESUME_TIMEOUT));
    return yield* Effect.failCause(commitExit.cause);
  },
);

const waitForDesktopUpdateTarget = Effect.fn("waitForDesktopUpdateTarget")(function* <
  EReady,
  ECommit,
>(
  targetVersion: string,
  nextReady: Effect.Effect<ServerLifecycleStreamReadyEvent, EReady>,
  retryCommit: Effect.Effect<void, ECommit>,
): Effect.fn.Return<ServerLifecycleStreamReadyEvent, EReady | ECommit | ServerUpdateTerminalError> {
  const maxCommitAttempts = 3;
  for (let attempt = 1; attempt <= maxCommitAttempts; attempt += 1) {
    const ready = yield* nextReady;
    if (ready.payload.environment.serverVersion === targetVersion) return ready;
    if (attempt === maxCommitAttempts) break;
    const retryExit = yield* retryCommit.pipe(Effect.exit);
    if (Exit.isSuccess(retryExit)) break;
    if (!isLegacyUpdateHandoffLoss(retryExit.cause)) {
      return yield* Effect.failCause(retryExit.cause);
    }
  }
  return yield* new ServerUpdateTerminalError({
    targetVersion,
    status: "failed",
    reason: DESKTOP_RESUMED_WITHOUT_UPDATE,
  });
});

function serverUpdateStateForProgressEvent(
  fromVersion: string,
  targetVersion: string,
  event: ServerSelfUpdateProgressEvent,
): Extract<ServerUpdateState, { status: "running" }> {
  return {
    status: "running",
    stage:
      event.type !== "complete"
        ? event.stage
        : event.result.method === "desktop-app" && event.result.desktopUpdateToken !== undefined
          ? "installing"
          : "resuming",
    fromVersion,
    targetVersion,
    ...(event.type === "complete" && event.result.updateId !== undefined
      ? { updateId: event.result.updateId }
      : {}),
  };
}

function serverUpdateStateForServerVersion(
  state: ServerUpdateState,
  serverVersion: string | null,
): ServerUpdateState {
  return state.status === "idle" ||
    state.status === "running" ||
    serverVersion === null ||
    state.fromVersion === serverVersion
    ? state
    : IDLE_SERVER_UPDATE_STATE;
}

function serverUpdateFailureMessage(error: unknown, resolve: MFunctionType = mFallback): string {
  return error instanceof Error
    ? (thrownErrorMessage(error, resolve) ?? error.message)
    : resolve(msg("Server update failed."));
}

/** The failed state's `message` and, when the text is ours, its marked text. */
function serverUpdateFailure(error: unknown): {
  readonly message: string;
  readonly i18nMessage?: MarkedText;
} {
  const i18nMessage =
    error instanceof Error ? errorI18nMessage(error) : [msg("Server update failed.")];
  return i18nMessage === undefined
    ? { message: serverUpdateFailureMessage(error) }
    : { message: serverUpdateFailureMessage(error), i18nMessage };
}

/** Marked text for a desktop app whose build track differs from its saved update track. */
function desktopTrackMismatchText(mismatch: {
  readonly buildChannel: DesktopUpdateChannel;
  readonly savedChannel: DesktopUpdateChannel;
}): string {
  return msg(
    "This {build, select, nightly {Nightly} other {Stable}} build can't update from the {saved, select, nightly {Nightly} other {Stable}} track on its own. Switch the update track back to {build, select, nightly {Nightly} other {Stable}}, or use Review beside Update track to retry the switch to {saved, select, nightly {Nightly} other {Stable}}.",
    { build: mismatch.buildChannel, saved: mismatch.savedChannel },
  );
}

const isServerSelfUpdateError = Schema.is(ServerSelfUpdateError);

/** Gives a host's track mismatch marked text; older hosts send only the English `reason`. */
function localizeServerSelfUpdateError<E>(error: E): E {
  if (!isServerSelfUpdateError(error) || error.trackMismatch === undefined) return error;
  return withI18nMessage(
    error,
    msg("Server update failed:"),
    desktopTrackMismatchText(error.trackMismatch),
  );
}

export function serverUpdateFailureText(
  state: Extract<ServerUpdateState, { status: "failed" }>,
  resolve: MFunctionType = mFallback,
): string {
  return state.i18nMessage === undefined
    ? state.message
    : resolveMarkedText(state.i18nMessage, resolve);
}

function isRpcSocketError(error: unknown): boolean {
  if (!isRpcClientError(error)) {
    return false;
  }
  switch (error.reason._tag) {
    case "SocketReadError":
    case "SocketWriteError":
    case "SocketCloseError":
      return true;
    default:
      return false;
  }
}

function isLegacyUpdateHandoffLoss(cause: Cause.Cause<unknown>): boolean {
  if (Cause.hasInterruptsOnly(cause)) {
    return true;
  }
  return (
    cause.reasons.length > 0 &&
    cause.reasons.every((reason) => Cause.isFailReason(reason) && isRpcSocketError(reason.error))
  );
}

function resolveServerUpdateProgressResult<E>(
  targetVersion: string,
  terminal: Option.Option<ServerSelfUpdateResult>,
  streamExit: Exit.Exit<void, E>,
  accepted?: ServerSelfUpdateResult,
): Effect.Effect<ServerSelfUpdateResult, E | ServerUpdateProgressIncompleteError> {
  if (
    Option.isSome(terminal) &&
    (Exit.isSuccess(streamExit) || isLegacyUpdateHandoffLoss(streamExit.cause))
  ) {
    return Effect.succeed(terminal.value);
  }
  if (Exit.isFailure(streamExit)) {
    if (accepted !== undefined && isLegacyUpdateHandoffLoss(streamExit.cause)) {
      return Effect.succeed(accepted);
    }
    return Effect.failCause(streamExit.cause);
  }
  return Effect.fail(new ServerUpdateProgressIncompleteError({ targetVersion }));
}

export function createServerUpdateCommands(
  configAtom: Atom.Atom<ServerConfig | null>,
  configScheduler = createAtomCommandScheduler(),
) {
  const runtime = connectionAtomRuntime;
  const updateScheduler = createAtomCommandScheduler();
  const configConcurrency = { mode: "serial" as const, key: () => "server" };
  const updateServer = createCommand(runtime, {
    label: "environment-data:server:update-server",
    scheduler: updateScheduler,
    concurrency: configConcurrency,
    execute: Effect.fn("ServerUpdate.updateServer")(function (
      input: ServerUpdateTarget,
      atomRegistry,
    ) {
      const stateAtom = serverUpdateStateAtom;
      let targetVersion = input.targetVersion;
      let fromVersion = atomRegistry.get(configAtom)?.environment.serverVersion ?? targetVersion;
      let currentStage: ServerUpdateStage = "downloading";
      let desktopCommitLostTransport = false;
      atomRegistry.set(stateAtom, {
        status: "running",
        stage: currentStage,
        fromVersion,
        targetVersion,
      });

      return Effect.gen(function* () {
        const environmentRegistry = yield* ServerConnection;
        const desktopCommitStarting = yield* Deferred.make<void>();
        const desktopReconnectObserverArmed = yield* Deferred.make<void>();
        const desktopReconnected = yield* Deferred.make<void>();
        let accepting: { readonly session: RpcSession; readonly at: string } | undefined;
        let acceptedAt: string | undefined;
        // The baseline only describes the accepting process if the request rides its session,
        // so the session read here is the one the request is sent on.
        const acceptingSession = currentSession().pipe(
          Effect.tap((session) =>
            Effect.sync(() => {
              acceptedAt = accepting?.session === session ? accepting.at : undefined;
            }),
          ),
        );
        yield* Deferred.await(desktopCommitStarting).pipe(
          Effect.andThen(
            SubscriptionRef.changes(environmentRegistry.state).pipe(
              Stream.tap(() => Deferred.succeed(desktopReconnectObserverArmed, undefined)),
              Stream.dropWhile((state) => state.phase === "connected"),
              Stream.filter((state) => state.phase === "connected"),
              Stream.runHead,
            ),
          ),
          Effect.andThen(Deferred.succeed(desktopReconnected, undefined)),
          Effect.forkChild,
        );
        const result = yield* configScheduler.schedule(
          atomRegistry,
          configConcurrency,
          input,
          Effect.gen(function* () {
            const currentConfig = atomRegistry.get(configAtom);
            fromVersion = currentConfig?.environment.serverVersion ?? targetVersion;
            atomRegistry.set(stateAtom, {
              status: "running",
              stage: currentStage,
              fromVersion,
              targetVersion,
            });
            // Only launcher updates carry an updateId. Read before the request so a ready from
            // after it can never pose as the accepting process.
            if (currentConfig?.environment.capabilities.serverSelfUpdate === "boot-service") {
              accepting = yield* environmentRegistry
                .runStream(
                  subscribeDynamicWithSession(WS_METHODS.subscribeServerLifecycle, () =>
                    Effect.succeed({}),
                  ),
                )
                .pipe(
                  Stream.filter(
                    (entry): entry is readonly [RpcSession, ServerLifecycleStreamReadyEvent] =>
                      entry[1].type === "ready",
                  ),
                  Stream.map(([session, ready]) => ({ session, at: ready.payload.at })),
                  Stream.runHead,
                  Effect.timeoutOption(SERVER_UPDATE_ACCEPTING_READY_TIMEOUT),
                  Effect.map((head) => Option.getOrUndefined(Option.flatten(head))),
                  Effect.orElseSucceed(() => undefined),
                );
            }

            const supportsProgress =
              currentConfig?.environment.capabilities.serverSelfUpdateProgress === true;
            const updateResult: ServerSelfUpdateResult = supportsProgress
              ? yield* Effect.gen(function* () {
                  let receivedProgress = false;
                  const terminal = yield* Ref.make<Option.Option<ServerSelfUpdateResult>>(
                    Option.none(),
                  );
                  const streamExit = yield* environmentRegistry
                    .runStream(
                      Stream.unwrap(
                        acceptingSession.pipe(
                          Effect.map((session) =>
                            runStreamInSession(
                              session,
                              WS_METHODS.serverUpdateServerWithProgress,
                              input,
                            ),
                          ),
                        ),
                      ),
                    )
                    .pipe(
                      Stream.runForEach((event) =>
                        Effect.sync(() => {
                          receivedProgress ||= event.type === "progress";
                          const state = serverUpdateStateForProgressEvent(
                            fromVersion,
                            targetVersion,
                            event,
                          );
                          currentStage = state.stage;
                          atomRegistry.set(stateAtom, state);
                        }).pipe(
                          Effect.andThen(
                            event.type === "complete"
                              ? Ref.set(terminal, Option.some(event.result))
                              : Effect.void,
                          ),
                        ),
                      ),
                      Effect.exit,
                    );
                  const selfUpdateMethod = currentConfig?.environment.capabilities.serverSelfUpdate;
                  // Desktop preparation needs its terminal commit token.
                  const accepted =
                    receivedProgress &&
                    (selfUpdateMethod === "boot-service" || selfUpdateMethod === "respawn")
                      ? { targetVersion, method: selfUpdateMethod }
                      : undefined;
                  return yield* resolveServerUpdateProgressResult(
                    targetVersion,
                    yield* Ref.get(terminal),
                    streamExit,
                    accepted,
                  );
                })
              : yield* Effect.gen(function* () {
                  const selfUpdateMethod = currentConfig?.environment.capabilities.serverSelfUpdate;
                  const exit = yield* environmentRegistry
                    .run(
                      acceptingSession.pipe(
                        Effect.flatMap((session) =>
                          requestInSession(session, WS_METHODS.serverUpdateServer, input),
                        ),
                      ),
                    )
                    .pipe(Effect.exit);
                  if (Exit.isSuccess(exit)) {
                    return exit.value;
                  }
                  if (
                    (selfUpdateMethod === "boot-service" || selfUpdateMethod === "respawn") &&
                    isLegacyUpdateHandoffLoss(exit.cause)
                  ) {
                    // Older servers can tear down the transport before their
                    // unary acknowledgement arrives. Treat only that transport
                    // loss as a handoff, then prove it by waiting for target ready.
                    return { targetVersion, method: selfUpdateMethod };
                  }
                  return yield* Effect.failCause(exit.cause);
                });

            if (
              updateResult.method === "desktop-app" &&
              updateResult.desktopUpdateToken !== undefined
            ) {
              yield* Deferred.succeed(desktopCommitStarting, undefined);
              yield* Deferred.await(desktopReconnectObserverArmed);
              const commitExit = yield* environmentRegistry
                .run(
                  request(WS_METHODS.serverCommitDesktopUpdate, {
                    requestId: updateResult.desktopUpdateToken,
                  }),
                )
                .pipe(Effect.exit);
              if (Exit.isFailure(commitExit) && !isLegacyUpdateHandoffLoss(commitExit.cause)) {
                return yield* Effect.failCause(commitExit.cause);
              }
              desktopCommitLostTransport = Exit.isFailure(commitExit);
            }

            targetVersion = updateResult.targetVersion;

            currentStage = "resuming";
            atomRegistry.set(stateAtom, {
              status: "running",
              stage: currentStage,
              fromVersion,
              targetVersion,
              ...(updateResult.updateId === undefined ? {} : { updateId: updateResult.updateId }),
            });
            return updateResult;
          }).pipe(Effect.mapError(localizeServerSelfUpdateError)),
        );

        // A track switch's desktop host already on its track's newest build only saved the
        // track; nothing restarts.
        if (
          result.method === "desktop-app" &&
          result.desktopUpdateToken === undefined &&
          result.targetVersion === fromVersion
        ) {
          atomRegistry.set(stateAtom, IDLE_SERVER_UPDATE_STATE);
          return result;
        }

        yield* nudgeReconnectDuringUpdateRestart({
          stateChanges: SubscriptionRef.changes(environmentRegistry.state),
          retryNow: environmentRegistry.retryNow(),
        }).pipe(Effect.forkChild);

        if (result.method === "desktop-app" && desktopCommitLostTransport) {
          yield* Deferred.await(desktopReconnected).pipe(
            Effect.timeout(SERVER_UPDATE_RESUME_TIMEOUT),
          );
        }

        const waitForReady = environmentRegistry
          .runStream(subscribe(WS_METHODS.subscribeServerLifecycle, {}))
          .pipe(
            Stream.filter(
              (event): event is ServerLifecycleStreamReadyEvent =>
                event.type === "ready" && matchesServerUpdateResumeEvent(result, event, acceptedAt),
            ),
            Stream.runHead,
            Effect.timeoutOption(SERVER_UPDATE_RESUME_TIMEOUT),
            Effect.map(Option.flatten),
          );
        const nextReady = waitForReady.pipe(
          Effect.flatMap(
            Option.match({
              onNone: () =>
                new ServerUpdateResumeTimeoutError({
                  targetVersion,
                }),
              onSome: Effect.succeed,
            }),
          ),
        );
        const desktopUpdateToken = result.desktopUpdateToken;
        const resumed =
          result.method === "desktop-app" && desktopUpdateToken !== undefined
            ? yield* waitForDesktopUpdateTarget(
                result.targetVersion,
                nextReady,
                runDesktopCommitWithReconnectObserver(
                  SubscriptionRef.changes(environmentRegistry.state),
                  environmentRegistry
                    .run(
                      request(WS_METHODS.serverCommitDesktopUpdate, {
                        requestId: desktopUpdateToken,
                      }),
                    )
                    .pipe(Effect.asVoid),
                ),
              )
            : yield* nextReady;
        yield* validateServerUpdateReadyEvent(result, resumed);

        atomRegistry.set(stateAtom, IDLE_SERVER_UPDATE_STATE);
        return result;
      }).pipe(
        Effect.onExit((exit) =>
          Effect.sync(() => {
            if (Exit.isSuccess(exit)) {
              return;
            }
            if (Cause.hasInterruptsOnly(exit.cause)) {
              atomRegistry.set(stateAtom, IDLE_SERVER_UPDATE_STATE);
              return;
            }
            atomRegistry.set(stateAtom, {
              status: "failed",
              stage: currentStage,
              fromVersion,
              targetVersion,
              ...serverUpdateFailure(Cause.squash(exit.cause)),
            });
          }),
        ),
      );
    }),
  });

  const updateStateAtom = Atom.make((get) =>
    serverUpdateStateForServerVersion(
      get(serverUpdateStateAtom),
      get(configAtom)?.environment.serverVersion ?? null,
    ),
  );
  const updateOutdatedServer = createCommand(runtime, {
    label: "server:update-outdated",
    scheduler: updateScheduler,
    concurrency: { mode: "singleFlight", key: () => "server" },
    execute: (input: ServerUpdateTarget & { readonly fromVersion?: string }, registry) => {
      let stage: ServerUpdateStage = "downloading";
      const fromVersion = input.fromVersion ?? input.targetVersion;
      const setStage = (next: ServerUpdateStage) =>
        Effect.sync(() => {
          stage = next;
          registry.set(serverUpdateStateAtom, {
            status: "running",
            stage,
            fromVersion,
            targetVersion: input.targetVersion,
          });
        });
      const { fromVersion: _from, ...request } = input;
      return setStage(stage).pipe(
        Effect.andThen(updateOutdatedCurrentServer(request, setStage)),
        Effect.onExit((exit) =>
          Effect.sync(() =>
            registry.set(
              serverUpdateStateAtom,
              Exit.isSuccess(exit) || Cause.hasInterruptsOnly(exit.cause)
                ? { status: "idle" }
                : {
                    status: "failed",
                    stage,
                    fromVersion,
                    targetVersion: input.targetVersion,
                    ...serverUpdateFailure(Cause.squash(exit.cause)),
                  },
            ),
          ),
        ),
      );
    },
  });
  return { updateServer, updateStateAtom, updateOutdatedServer };
}
