import * as Effect from "effect/Effect";
import * as Option from "effect/Option";
import * as Schema from "effect/Schema";
import * as Stream from "effect/Stream";
import * as SubscriptionRef from "effect/SubscriptionRef";
import { AsyncResult, Atom, type AtomRegistry } from "effect/reactivity";
import { reuseUnchanged } from "../../core/serverConfigProjection.ts";
import {
  createRuntimeCommand,
  revalidateOnMount,
  refreshEveryUntilFinal,
  refreshOnSignalWhileRead,
  type AtomCommandConcurrency,
  type AtomCommandScheduler,
} from "../../core/atomRuntime.ts";
import { ServerConnection, SessionOwner } from "../connection.ts";
import { type ConnectionState, type ConnectionError } from "../model.ts";
import * as Rpc from "../rpc.ts";
import type { RpcSession } from "../session.ts";
const isRpcUnavailableError = Schema.is(Rpc.RpcUnavailableError);
export * from "../../core/atomRuntime.ts";
export type QueryPersistence<A> = {
  readonly load: (key: string) => Effect.Effect<Option.Option<A>>;
  readonly save: (key: string, value: A) => Effect.Effect<void>;
};
export function runInServer<A, E, R>(effect: Effect.Effect<A, E, R>) {
  return ServerConnection.pipe(Effect.flatMap((connection) => connection.run(effect)));
}
export function followStream<A, E, R>(stream: Stream.Stream<A, E, R>) {
  return Stream.unwrap(
    ServerConnection.pipe(Effect.map((connection) => connection.runStream(stream))),
  );
}
type ConnectionView = readonly [ConnectionState, Option.Option<RpcSession>];
const connectionAtoms = new WeakMap<
  object,
  Atom.Atom<AsyncResult.AsyncResult<ConnectionView, unknown>>
>();
export function connectionAtom<R, E>(runtime: Atom.AtomRuntime<ServerConnection | R, E>) {
  let atom = connectionAtoms.get(runtime);
  if (atom === undefined) {
    atom = runtime.atom(
      Stream.unwrap(
        ServerConnection.pipe(
          Effect.map((connection) =>
            Stream.zipLatest(
              SubscriptionRef.changes(connection.state),
              SubscriptionRef.changes(connection.session),
            ),
          ),
        ),
      ),
    );
    connectionAtoms.set(runtime, atom);
  }
  return atom;
}
export interface QueryOptions<Input, A, E, R> {
  readonly label: string;
  readonly execute: (
    input: Input,
    emit: (value: A) => Effect.Effect<void>,
    previous: Option.Option<A>,
  ) => Effect.Effect<A, E, R>;
  readonly persistence?: QueryPersistence<A>;
  readonly staleTimeMs?: number;
  readonly idleTtlMs?: number;
  readonly refreshIntervalMs?: number;
  readonly refreshTrigger?: (
    input: Input,
    query: Atom.Atom<AsyncResult.AsyncResult<A, unknown>>,
  ) => Atom.Atom<unknown> | undefined;
  readonly isFinal?: (value: A) => boolean;
  readonly onAnswer?: (
    input: Input,
    value: A,
    registry: AtomRegistry.AtomRegistry,
  ) => Effect.Effect<void>;
}
export function createQueryAtomFamily<R, ER, Input, A, E>(
  runtime: Atom.AtomRuntime<ServerConnection | R, ER>,
  options: QueryOptions<
    Input,
    A,
    E,
    SessionOwner | ServerConnection | AtomRegistry.AtomRegistry | R
  >,
) {
  const connected = connectionAtom(runtime);
  const family = Atom.family((key: string) => {
    const input = JSON.parse(key) as Input;
    const cache = runtime
      .atom((get) => {
        const view = AsyncResult.getOrElse(get(connected), () => null);
        const previous = Option.flatMap(
          get.self<AsyncResult.AsyncResult<A, unknown>>(),
          AsyncResult.value,
        );
        const share = (value: A) => reuseUnchanged(Option.getOrUndefined(previous), value);
        const emit = (value: A) =>
          Effect.sync(() => get.setSelf(AsyncResult.success(share(value), { waiting: true }))).pipe(
            Effect.andThen(Effect.promise(() => Promise.resolve())),
          );
        const execute: Effect.Effect<
          A,
          E | ConnectionError | Rpc.RpcUnavailableError,
          SessionOwner | ServerConnection | AtomRegistry.AtomRegistry | R
        > = Effect.suspend(
          (): Effect.Effect<
            A,
            E | ConnectionError | Rpc.RpcUnavailableError,
            SessionOwner | ServerConnection | AtomRegistry.AtomRegistry | R
          > => {
            if (view === null) return Effect.never;
            const [state, session] = view;
            if (state.phase === "connected" && Option.isSome(session)) {
              return options.execute(input, emit, previous).pipe(
                Effect.catchIf(
                  (error): error is E & Rpc.RpcUnavailableError => isRpcUnavailableError(error),
                  (error) =>
                    SessionOwner.pipe(
                      Effect.flatMap((owner) => SubscriptionRef.get(owner.session)),
                      Effect.flatMap((current) =>
                        Option.isSome(current) && current.value === session.value
                          ? Effect.fail(error)
                          : Effect.never,
                      ),
                    ),
                ),
                Effect.map(share),
                Effect.tap(
                  (value) => options.onAnswer?.(input, value, get.registry) ?? Effect.void,
                ),
              );
            }
            if (
              (state.phase === "connecting" || state.phase === "retrying") &&
              (state.lastFailure === null || Option.isSome(previous))
            )
              return Effect.never;
            return Effect.fail(
              state.lastFailure ??
                new Rpc.RpcUnavailableError({ message: "Server is not connected." }),
            );
          },
        );
        return runInServer(
          Effect.gen(function* () {
            const saved =
              Option.isSome(previous) || options.persistence === undefined
                ? previous
                : yield* options.persistence.load(key);
            if (Option.isSome(saved) && (view === null || view[0].phase !== "connected"))
              return saved.value;
            if (Option.isNone(previous) && Option.isSome(saved)) yield* emit(saved.value);
            return yield* execute.pipe(
              Effect.tap(
                (value) =>
                  options.persistence?.save(key, value).pipe(Effect.forkScoped) ?? Effect.void,
              ),
            );
          }),
        );
      })
      .pipe(Atom.setIdleTTL(options.idleTtlMs ?? 300_000));
    const final = (result: AsyncResult.AsyncResult<A, unknown>) =>
      options.isFinal !== undefined && Option.exists(AsyncResult.value(result), options.isFinal);
    const polled =
      options.refreshIntervalMs === undefined
        ? cache
        : cache.pipe(refreshEveryUntilFinal(options.refreshIntervalMs, final));
    const trigger = options.refreshTrigger?.(input, polled);
    return (
      trigger === undefined ? polled : polled.pipe(refreshOnSignalWhileRead(trigger, final))
    ).pipe(Atom.setIdleTTL(options.idleTtlMs ?? 300_000));
  });
  type Query = ReturnType<typeof family>;
  const members = new WeakMap<Query, Map<string | undefined, Query>>();
  return (input: Input, mountScope?: string): Query => {
    const key = JSON.stringify(input);
    const cache = family(key);
    let scopes = members.get(cache);
    if (scopes === undefined) {
      scopes = new Map();
      members.set(cache, scopes);
    }
    let member = scopes.get(mountScope);
    if (member === undefined) {
      member = cache.pipe(
        revalidateOnMount(options.staleTimeMs ?? 30_000),
        Atom.withLabel(`${options.label}:${key}`),
      );
      scopes.set(mountScope, member);
    }
    return member;
  };
}
export function createSubscriptionAtomFamily<R, ER, Input, A, E>(
  runtime: Atom.AtomRuntime<ServerConnection | R, ER>,
  options: {
    readonly label: string;
    readonly sensitiveInput?: boolean;
    readonly subscribe: (input: Input) => Stream.Stream<A, E, SessionOwner | R>;
    readonly idleTtlMs?: number;
    readonly completedTtlMs?: number;
    readonly completeWhen?: (value: A) => boolean;
  },
) {
  const live = Atom.family((key: string) =>
    runtime
      .atom(
        followStream(options.subscribe(JSON.parse(key) as Input)).pipe(
          options.completeWhen ? Stream.takeUntil(options.completeWhen) : (stream) => stream,
        ),
      )
      .pipe(
        Atom.setIdleTTL(options.idleTtlMs ?? 300_000),
        Atom.withLabel(options.sensitiveInput ? options.label : `${options.label}:${key}`),
      ),
  );
  const completed = Atom.family((_key: string) =>
    Atom.make(Option.none<A>()).pipe(Atom.setIdleTTL(options.completedTtlMs ?? 0)),
  );
  const family = Atom.family((key: string) =>
    Atom.make((get) => {
      const done = get(completed(key));
      if (Option.isSome(done)) return AsyncResult.success(done.value);
      const result = get(live(key));
      if (
        options.completedTtlMs !== undefined &&
        AsyncResult.isSuccess(result) &&
        !result.waiting &&
        options.completeWhen?.(result.value)
      )
        get.set(completed(key), Option.some(result.value));
      return result;
    }).pipe(Atom.setIdleTTL(options.idleTtlMs ?? 300_000)),
  );
  return (input: Input) =>
    options.completeWhen && options.completedTtlMs !== undefined
      ? family(JSON.stringify(input))
      : live(JSON.stringify(input));
}
export function createCommand<R, ER, Input, A, E>(
  runtime: Atom.AtomRuntime<ServerConnection | R, ER>,
  options: {
    readonly label: string;
    readonly execute: (
      input: Input,
      registry: AtomRegistry.AtomRegistry,
    ) => Effect.Effect<A, E, SessionOwner | ServerConnection | R>;
    readonly scheduler?: AtomCommandScheduler;
    readonly concurrency?: AtomCommandConcurrency<Input>;
  },
) {
  const command = createRuntimeCommand(runtime, {
    ...options,
    execute: (input: Input, registry: AtomRegistry.AtomRegistry) =>
      runInServer(options.execute(input, registry)),
  });
  const connected = connectionAtom(runtime);
  const allowed = Atom.make(
    (get) => AsyncResult.getOrElse(get(connected), () => null)?.[0].phase === "connected",
  );
  return { ...command, permissionAtom: (_input?: Input) => allowed };
}
export function createRpcQueryAtomFamily<R, ER, Tag extends Rpc.RpcUnaryTag>(
  runtime: Atom.AtomRuntime<ServerConnection | R, ER>,
  options: Omit<
    QueryOptions<
      Rpc.RpcInput<Tag>,
      Rpc.RpcSuccess<Tag>,
      Rpc.RpcFailure<Tag> | Rpc.RpcUnavailableError,
      SessionOwner | ServerConnection | R
    >,
    "execute"
  > & {
    readonly tag: Tag;
    readonly execute?: QueryOptions<
      Rpc.RpcInput<Tag>,
      Rpc.RpcSuccess<Tag>,
      Rpc.RpcFailure<Tag> | Rpc.RpcUnavailableError,
      SessionOwner | ServerConnection | R
    >["execute"];
  },
) {
  return createQueryAtomFamily(runtime, {
    ...options,
    execute: options.execute ?? ((input) => Rpc.request(options.tag, input)),
  });
}
export function createRpcSubscriptionAtomFamily<R, ER, Tag extends Rpc.RpcSubscriptionTag>(
  runtime: Atom.AtomRuntime<ServerConnection | R, ER>,
  options: {
    readonly label: string;
    readonly tag: Tag;
    readonly idleTtlMs?: number;
    readonly completedTtlMs?: number;
    readonly completeWhen?: (value: Rpc.RpcStreamValue<Tag>) => boolean;
  },
) {
  return createSubscriptionAtomFamily(runtime, {
    ...options,
    subscribe: (input: Rpc.RpcInput<Tag>) => Rpc.subscribe(options.tag, input),
  });
}
export function createRpcCommand<R, ER, Tag extends Rpc.RpcUnaryTag>(
  runtime: Atom.AtomRuntime<ServerConnection | R, ER>,
  options: {
    readonly label: string;
    readonly tag: Tag;
    readonly scheduler?: AtomCommandScheduler;
    readonly concurrency?: AtomCommandConcurrency<Rpc.RpcInput<Tag>>;
    readonly onSuccess?: (
      input: Rpc.RpcInput<Tag>,
      registry: AtomRegistry.AtomRegistry,
      result: Rpc.RpcSuccess<Tag>,
    ) => Effect.Effect<void, never, R>;
  },
) {
  return createCommand(runtime, {
    ...options,
    execute: (input: Rpc.RpcInput<Tag>, registry) =>
      Rpc.request(options.tag, input).pipe(
        Effect.tap((result) => options.onSuccess?.(input, registry, result) ?? Effect.void),
      ),
  });
}
