import type { ProjectionData } from "./projectionData.ts";
import type { EnvironmentRpcStreamFailure } from "../rpc/client.ts";
import type { BaseServerConfig } from "./serverConfigProjection.ts";
import { subscriptionRetryDelay, type SubscriptionOptions } from "./durableStream.ts";
import type { ShellCacheOrigin } from "../platform/persistence.ts";
import { mFallback, msg } from "gt-i18n";
import type { MFunctionType } from "gt-i18n/types";
import type {
  ExecutionEnvironmentDescriptor,
  OrchestrationV2ShellSnapshot as NativeShellSnapshot,
  OrchestrationV2ShellStreamItem as NativeShellItem,
  ThreadId,
  ThreadPullRequestLink,
} from "@t3tools/contracts";
import * as Cause from "effect/Cause";
import * as Clock from "effect/Clock";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as Exit from "effect/Exit";
import * as Fiber from "effect/Fiber";
import * as Option from "effect/Option";
import * as Queue from "effect/Queue";
import * as Ref from "effect/Ref";
import * as Semaphore from "effect/Semaphore";
import * as Stream from "effect/Stream";
import * as SubscriptionRef from "effect/SubscriptionRef";
import * as SynchronizedRef from "effect/SynchronizedRef";
import { safeErrorLogAttributes } from "../errors/safeLog.ts";
import { runCachePersistence } from "../state/cachePersistence.ts";
import {
  applyShellStreamEvents,
  type ShellStreamEvent,
  mergeShellSnapshotProjects,
  reuseUnchangedThreadShells,
  sameThreadPullRequests,
} from "./shellReducer.ts";
export type ShellSnapshot = ProjectionData<NativeShellSnapshot>;
type OrchestrationV2ShellSnapshot = ShellSnapshot;
type OrchestrationV2ShellStreamItem = ProjectionData<NativeShellItem>;

type DeferredShellSnapshot = ProjectionData<
  import("../state/shellPullRequests.ts").DeferredShellSnapshot
>;
type ShellSnapshotOptions = import("../state/shellSnapshotHttp.ts").ShellSnapshotOptions;
export type ShellStatus = "empty" | "cached" | "synchronizing" | "live";

export interface ShellState<Snapshot extends ShellSnapshot = ShellSnapshot> {
  readonly snapshot: Option.Option<Snapshot>;
  readonly status: ShellStatus;
  readonly error: Option.Option<string>;
  /**
   * Changes with each authoritative snapshot (not enrichment refreshes); 0 until the first one.
   * Thread families read for an older generation may miss changes from before the latest snapshot,
   * so they are read again.
   */
  readonly generation: number;
  /** Sequences of the thread removals applied since the latest authoritative snapshot. */
  readonly removedAt: ReadonlyMap<ThreadId, number>;
}

const EMPTY_REMOVALS: ReadonlyMap<ThreadId, number> = new Map();
// Shared by every shell state, so a rebuilt one never reuses a generation another already used.
let lastShellGeneration = 0;

export const EMPTY_SHELL_STATE: ShellState = {
  snapshot: Option.none(),
  status: "empty",
  error: Option.none(),
  generation: 0,
  removedAt: EMPTY_REMOVALS,
};

function shellStatusForSnapshot(
  snapshot: Option.Option<OrchestrationV2ShellSnapshot>,
): ShellStatus {
  return Option.isSome(snapshot) ? "cached" : "empty";
}

const SHELL_SYNCHRONIZATION_ERROR_MESSAGE = msg("Could not synchronize environment data.");

/** @public The shell's sync error in the active language; other messages stay as they are. */
export function shellErrorText(error: string, resolve: MFunctionType = mFallback): string {
  return error === SHELL_SYNCHRONIZATION_ERROR_MESSAGE ? resolve(error) : error;
}

/**
 * Replay does not refresh the older-settled cut, rows that left the newest window, or
 * projections the server rebuilt, so drift grows with the age of the last server snapshot.
 */
const CACHE_RESUME_MAX_AGE_MILLIS = 12 * 60 * 60 * 1000;

// How long a ready socket waits for the early HTTP answer before it resumes held rows itself.
// The supervisor's quick probe allows a live host the same time. A proxy that drops `/api`
// without an answer would otherwise hold each connect for the full HTTP timeout.
const EARLY_LOAD_GRACE = "3 seconds";

type ShellOriginIdentity = Omit<ShellCacheOrigin, "snapshotAt">;

interface ShellSubscription<ConfigFailure> {
  readonly session: ShellSession<ConfigFailure>;
  /** What a snapshot from this subscription descends from; null when the server did not say. */
  readonly identity: ShellOriginIdentity | null;
}

function shellIdentity(
  environment: Pick<ExecutionEnvironmentDescriptor, "serverVersion" | "databaseMigration">,
  flags: { readonly shellThreadFamilies?: boolean; readonly shellOlderSettled?: boolean },
): ShellOriginIdentity {
  const omitIdleSubagents = flags.shellThreadFamilies === true;
  return {
    serverVersion: environment.serverVersion,
    // Migrations rewrite projections without events, so a migrated server reloads.
    databaseMigration: environment.databaseMigration ?? null,
    omitIdleSubagents,
    omitOlderSettled: flags.shellOlderSettled === true && omitIdleSubagents,
  };
}

/** Null for a server whose descriptor does not name its shell flags; only its config does. */
function descriptorShellIdentity(
  descriptor: Omit<ExecutionEnvironmentDescriptor, "environmentId"> | undefined,
): ShellOriginIdentity | null {
  if (descriptor?.capabilities.shellThreadFamilies === undefined) return null;
  return shellIdentity(descriptor, descriptor.capabilities);
}

function sameShellIdentity(left: ShellOriginIdentity, right: ShellOriginIdentity): boolean {
  return (
    left.serverVersion === right.serverVersion &&
    left.databaseMigration === right.databaseMigration &&
    left.omitIdleSubagents === right.omitIdleSubagents &&
    left.omitOlderSettled === right.omitOlderSettled
  );
}

function canResumeFrom(
  origin: ShellCacheOrigin | undefined,
  identity: ShellOriginIdentity | null,
  now: number,
): boolean {
  if (origin === undefined || identity === null) return false;
  const age = now - origin.snapshotAt;
  return sameShellIdentity(origin, identity) && age >= 0 && age < CACHE_RESUME_MAX_AGE_MILLIS;
}

type HttpShellOutcome =
  | { readonly kind: "snapshot"; readonly projectIdentities: string | undefined }
  /** The server can replay from the rows the client holds. */
  | { readonly kind: "resumable" }
  | { readonly kind: "failed" };

interface EarlyShellLoad<Prepared> {
  readonly prepared: Prepared;
  readonly identity: ShellOriginIdentity;
  readonly fiber: Fiber.Fiber<HttpShellOutcome>;
  // One subscription uses a load; a later one on the same connection decides again.
  readonly claimed: boolean;
}

interface LiveShell<Snapshot extends ShellSnapshot = ShellSnapshot> {
  readonly snapshot: Snapshot;
  // Read together with the rows, so a save never pairs them with another snapshot's origin.
  readonly origin: ShellCacheOrigin | undefined;
}

type NativeConfigFailure = Effect.Error<import("../rpc/session.ts").RpcSession["initialConfig"]>;
type NativeCacheFailure = import("../platform/persistence.ts").ConnectionPersistenceError;
type NativeSubscriptionFailure = EnvironmentRpcStreamFailure<
  typeof import("@t3tools/contracts").ORCHESTRATION_V2_WS_METHODS.subscribeShell
>;
export interface ShellSession<ConfigFailure = NativeConfigFailure> {
  readonly initialConfig: Effect.Effect<BaseServerConfig, ConfigFailure>;
}
export interface ShellRuntimePorts<
  Prepared,
  Snapshot extends ShellSnapshot = ShellSnapshot,
  CacheFailure = NativeCacheFailure,
  ConfigFailure = NativeConfigFailure,
  SubscriptionFailure = NativeSubscriptionFailure,
> {
  readonly cache: {
    readonly loadShell: () => Effect.Effect<Option.Option<CachedSnapshot<Snapshot>>, CacheFailure>;
    readonly saveShell: (
      snapshot: Snapshot,
      origin?: ShellCacheOrigin,
    ) => Effect.Effect<void, CacheFailure>;
  };
  readonly prepared: SubscriptionRef.SubscriptionRef<Option.Option<Prepared>>;
  readonly descriptor: (
    prepared: Prepared,
  ) => Omit<ExecutionEnvironmentDescriptor, "environmentId"> | undefined;
  readonly sameConnection: (left: Prepared, right: Prepared) => boolean;
  readonly connectionChanges: Stream.Stream<"synchronizing" | "disconnected" | "ready">;
  readonly wakeups: Stream.Stream<unknown>;
  readonly snapshotLoader: {
    readonly load: (
      prepared: Prepared,
      options?: ShellSnapshotOptions,
    ) => Effect.Effect<Option.Option<HttpAnswer<Snapshot>>>;
  };
  readonly subscribe: (
    makeInput: (session: ShellSession<ConfigFailure>) => Effect.Effect<ShellSubscribeInput>,
    options?: SubscriptionOptions<SubscriptionFailure>,
  ) => Stream.Stream<
    readonly [ShellSession<ConfigFailure>, ShellItem<Snapshot>],
    SubscriptionFailure
  >;
  readonly observeServerTime: (serverTimeMs: number, receivedAtMs: number) => void;
}
type DeferredSnapshot<Snapshot extends ShellSnapshot> = {
  readonly snapshot: Snapshot;
  readonly loadPullRequests?: DeferredShellSnapshot["loadPullRequests"];
};
type CachedSnapshot<Snapshot extends ShellSnapshot> = DeferredSnapshot<Snapshot> & {
  readonly origin?: ShellCacheOrigin | undefined;
};
type HttpAnswer<Snapshot extends ShellSnapshot> =
  | (DeferredSnapshot<Snapshot> & { readonly projectIdentities?: string | undefined })
  | ProjectionData<import("@t3tools/contracts").OrchestrationV2ShellResumable>;
type ShellItem<Snapshot extends ShellSnapshot> =
  | Exclude<
      OrchestrationV2ShellStreamItem,
      { readonly kind: "snapshot" | "thread.updated" | "project.updated" }
    >
  | (Omit<Extract<OrchestrationV2ShellStreamItem, { readonly kind: "snapshot" }>, "snapshot"> & {
      readonly snapshot: Snapshot;
    })
  | (Omit<
      Extract<OrchestrationV2ShellStreamItem, { readonly kind: "thread.updated" }>,
      "thread"
    > & { readonly thread: Snapshot["threads"][number] })
  | (Omit<
      Extract<OrchestrationV2ShellStreamItem, { readonly kind: "project.updated" }>,
      "project"
    > & { readonly project: Snapshot["projects"][number] });
type ShellStateOf<Snapshot extends ShellSnapshot> = ShellState<Snapshot>;
type LiveShellOf<Snapshot extends ShellSnapshot> = LiveShell<Snapshot>;
type ShellSubscribeInput = {
  readonly afterSequence?: number;
  readonly requestCompletionMarker?: true;
  readonly omitIdleSubagents?: true;
  readonly omitOlderSettled?: true;
  readonly httpSnapshotFallback?: true;
  readonly knownProjectIdentities?: string;
};
export const makeShellState = Effect.fn("ShellState.make")(function* <
  Prepared,
  Snapshot extends ShellSnapshot,
  CacheFailure = NativeCacheFailure,
  ConfigFailure = NativeConfigFailure,
  SubscriptionFailure = NativeSubscriptionFailure,
>(ports: ShellRuntimePorts<Prepared, Snapshot, CacheFailure, ConfigFailure, SubscriptionFailure>) {
  type OrchestrationV2ShellSnapshot = Snapshot;
  type OrchestrationV2ShellStreamItem = ShellItem<Snapshot>;
  type OrchestrationV2ThreadShell = Snapshot["threads"][number];
  type CachedShellSnapshot = CachedSnapshot<Snapshot>;

  type ShellState = ShellStateOf<Snapshot>;
  type DeferredShellSnapshot = DeferredSnapshot<Snapshot>;

  type LiveShell = LiveShellOf<Snapshot>;
  const { cache, snapshotLoader, sameConnection, observeServerTime } = ports;
  const supervisor = { prepared: ports.prepared };
  const cached = yield* cache.loadShell().pipe(
    Effect.catch((error) =>
      Effect.logWarning("Could not load cached environment shell.").pipe(
        Effect.annotateLogs({
          ...safeErrorLogAttributes(error),
        }),
        Effect.as(Option.none<CachedShellSnapshot>()),
      ),
    ),
  );
  const cachedOrigin = Option.isSome(cached) ? cached.value.origin : undefined;
  const cachedSnapshot = Option.map(cached, (entry) => entry.snapshot);
  const state = yield* SubscriptionRef.make<ShellState>({
    ...EMPTY_SHELL_STATE,
    snapshot: cachedSnapshot,
    status: shellStatusForSnapshot(cachedSnapshot),
  });
  const awaitingCompletion = yield* Ref.make(false);
  const activeSubscription = yield* Ref.make<ShellSubscription<ConfigFailure> | null>(null);
  // The server snapshot the in-memory rows descend from, directly or through the cache.
  // Only a server snapshot renews it; `snapshot-required` drops it.
  const origin = yield* Ref.make(cachedOrigin);
  const reloadRequests = yield* Queue.unbounded<void>();
  let defectRetries = 0;
  const latestLive = yield* Ref.make<Option.Option<LiveShell>>(Option.none());
  const persistence = yield* Queue.sliding<OrchestrationV2ShellSnapshot>(1);

  const persistenceLock = yield* Semaphore.make(1);
  let lastPersisted: LiveShell | undefined;
  // Rows still waiting for their deferred pull request links, which must not be saved:
  // the cache would keep them without links until the next server refresh.
  let pendingLinkRows: ReadonlySet<OrchestrationV2ThreadShell> = new Set();
  const persistLatest = Effect.fn("ShellState.persistLatest")(function* (flush: boolean) {
    while (true) {
      const latest = yield* Ref.get(latestLive);
      if (Option.isNone(latest) || latest.value === lastPersisted) return;
      const { snapshot, origin } = latest.value;
      if (snapshot.threads.some((thread) => pendingLinkRows.has(thread))) return;
      if (
        lastPersisted !== undefined &&
        origin === lastPersisted.origin &&
        snapshot.snapshotSequence >= lastPersisted.snapshot.snapshotSequence &&
        snapshot.schemaVersion === lastPersisted.snapshot.schemaVersion &&
        snapshot.projects === lastPersisted.snapshot.projects &&
        snapshot.threads === lastPersisted.snapshot.threads &&
        snapshot.archivedThreads === lastPersisted.snapshot.archivedThreads
      ) {
        // Keep the live cursor without rewriting the rows. Remember it here too so a
        // later authoritative reset to a lower sequence still reaches the cache.
        lastPersisted = latest.value;
        return;
      }
      const saved = yield* cache.saveShell(snapshot, origin).pipe(
        Effect.as(true),
        Effect.catch((error) =>
          Effect.logWarning("Could not persist environment shell cache.").pipe(
            Effect.annotateLogs({ ...safeErrorLogAttributes(error) }),
            Effect.as(false),
          ),
        ),
      );
      if (!saved) return;
      lastPersisted = latest.value;
      if (!flush) return;
    }
  }, persistenceLock.withPermit);
  const persist = () => persistLatest(false);
  const flushLiveShellSnapshot = persistLatest(true);

  // Register before scoped worker fibers so reverse finalizer order interrupts
  // those fibers first and this flush sees a stable latestLiveSnapshot.
  yield* Effect.addFinalizer(() => flushLiveShellSnapshot);

  yield* runCachePersistence(persistence, persist).pipe(Effect.forkScoped);

  const setDisconnected = Ref.set(awaitingCompletion, false).pipe(
    Effect.andThen(
      SubscriptionRef.update(state, (current) => ({
        ...current,
        status: shellStatusForSnapshot(current.snapshot),
      })),
    ),
    Effect.andThen(flushLiveShellSnapshot.pipe(Effect.forkScoped)),
    Effect.asVoid,
  );
  const setSynchronizing = SubscriptionRef.update(state, (current) => ({
    ...current,
    status: "synchronizing" as const,
    error: Option.none(),
  }));
  const setReady = SubscriptionRef.update(state, (current) =>
    current.status === "live"
      ? current
      : {
          ...current,
          status: "synchronizing" as const,
          error: Option.none(),
        },
  );
  const setStreamError = (error: unknown) =>
    Ref.set(awaitingCompletion, false).pipe(
      Effect.andThen(Effect.logWarning("Could not synchronize the environment shell.")),
      Effect.annotateLogs({
        ...safeErrorLogAttributes(error),
      }),
      Effect.andThen(
        SubscriptionRef.update(state, (current) => ({
          ...current,
          status: shellStatusForSnapshot(current.snapshot),
          error: Option.some(SHELL_SYNCHRONIZATION_ERROR_MESSAGE),
        })),
      ),
    );

  // Server items and deferred link fills both read the snapshot and write it back; one at a
  // time, so neither can overwrite what the other wrote in between.
  const snapshotWriteLock = yield* Semaphore.make(1);

  const applyLocked = Effect.fnUntraced(function* (
    items: ReadonlyArray<OrchestrationV2ShellStreamItem>,
    /** What an authoritative snapshot among the items descends from. */
    identity: ShellOriginIdentity | null,
    /** Set for an HTTP snapshot: the rows that still wait for their pull request links. */
    pendingLinkIds?: ReadonlySet<ThreadId>,
  ) {
    const initial = yield* SubscriptionRef.get(state);
    // No socket has confirmed an HTTP snapshot, so it never makes the shell live.
    const fromHttp = pendingLinkIds !== undefined;
    const disconnected = initial.status === "empty" || initial.status === "cached";
    let waiting = yield* Ref.get(awaitingCompletion);
    let next = initial;
    let receivedAuthoritativeSnapshot = false;
    let snapshotRequired = false;
    let deltas: Array<ShellStreamEvent> = [];
    const receivedAtMs = yield* Clock.currentTimeMillis;
    const flushDeltas = () => {
      if (deltas.length > 0 && Option.isSome(next.snapshot)) {
        let sequence = next.snapshot.value.snapshotSequence;
        let removedAt: Map<ThreadId, number> | undefined;
        for (const delta of deltas) {
          if (delta.sequence <= sequence) continue;
          switch (delta.kind) {
            case "thread.removed":
              removedAt ??= new Map(next.removedAt);
              removedAt.set(delta.threadId, delta.sequence);
              break;
            case "thread.updated":
              // Replayed catch-up deltas may predate a backward host clock correction.
              if (!waiting) {
                observeServerTime(DateTime.toEpochMillis(delta.thread.updatedAt), receivedAtMs);
              }
              break;
            case "project.updated":
            case "project.removed":
              break;
            default:
              continue;
          }
          sequence = delta.sequence;
        }
        next = {
          ...next,
          removedAt: removedAt ?? next.removedAt,
          snapshot: Option.some(applyShellStreamEvents(next.snapshot.value, deltas)),
          status: waiting ? "synchronizing" : "live",
          error: Option.none(),
        };
      }
      deltas = [];
    };
    for (const item of items) {
      if (item.kind === "snapshot-required") {
        snapshotRequired = true;
        continue;
      }
      if (item.kind !== "snapshot" && item.kind !== "synchronized") {
        deltas.push(item);
        continue;
      }
      // Snapshots can reset the cursor; completion markers change the sync status.
      flushDeltas();
      if (item.kind === "synchronized") {
        waiting = false;
        if (Option.isSome(next.snapshot)) {
          next = {
            ...next,
            status: "live",
            error: Option.none(),
            // A cache resume that caught up is as current as a snapshot for generation readers.
            generation: next.generation === 0 ? ++lastShellGeneration : next.generation,
          };
        }
        continue;
      }
      const authoritative = item.resolvedRepositoryIdentityRoots === undefined;
      const nextSnapshot = mergeShellSnapshotProjects(
        Option.getOrNull(next.snapshot),
        item.snapshot,
        item.resolvedRepositoryIdentityRoots === undefined
          ? undefined
          : { resolvedRepositoryIdentityRoots: item.resolvedRepositoryIdentityRoots },
      );
      if (authoritative) receivedAuthoritativeSnapshot = true;
      next = {
        snapshot: Option.some(nextSnapshot),
        status:
          fromHttp && disconnected ? "cached" : waiting || fromHttp ? "synchronizing" : "live",
        error: Option.none(),
        generation: authoritative ? ++lastShellGeneration : next.generation,
        removedAt: authoritative ? EMPTY_REMOVALS : next.removedAt,
      };
    }
    flushDeltas();
    yield* Ref.set(awaitingCompletion, waiting);
    let nextOrigin = yield* Ref.get(origin);
    if (snapshotRequired) {
      // The rows stay on screen but reload before the next resume; the cache keeps the old
      // origin until that reload saves, which costs at most one more refusal.
      nextOrigin = undefined;
      yield* Ref.set(origin, nextOrigin);
      yield* Queue.offer(reloadRequests, undefined);
    } else if (receivedAuthoritativeSnapshot) {
      nextOrigin =
        identity === null ? undefined : { ...identity, snapshotAt: yield* Clock.currentTimeMillis };
      yield* Ref.set(origin, nextOrigin);
    }
    if (next === initial) return;
    if (pendingLinkIds !== undefined && Option.isSome(next.snapshot)) {
      pendingLinkRows = new Set(
        next.snapshot.value.threads.filter((thread) => pendingLinkIds.has(thread.id)),
      );
    }
    if (Option.isSome(next.snapshot)) {
      yield* Ref.set(
        latestLive,
        Option.some({ snapshot: next.snapshot.value, origin: nextOrigin }),
      );
    }
    yield* SubscriptionRef.set(state, next);
    if (next.snapshot !== initial.snapshot && Option.isSome(next.snapshot)) {
      yield* Queue.offer(persistence, next.snapshot.value);
    }
  });

  const applyItems = Effect.fn("ShellState.applyItems")(function* (
    entries: ReadonlyArray<readonly [ShellSession<ConfigFailure>, OrchestrationV2ShellStreamItem]>,
  ) {
    // Read under the lock: items buffered across a session change must not land on the
    // rows the next session loaded.
    const subscription = yield* Ref.get(activeSubscription);
    yield* applyLocked(
      entries.flatMap(([session, item]) => (session === subscription?.session ? [item] : [])),
      subscription?.identity ?? null,
    );
  }, snapshotWriteLock.withPermit);

  const stateScope = yield* Effect.scope;
  // Each full snapshot supersedes the previous one's fill; links from an older snapshot must
  // not land on rows a newer snapshot reused.

  let activeFill: Fiber.Fiber<void> | undefined;
  const cancelActiveFill = Effect.suspend(() => {
    const fill = activeFill;
    activeFill = undefined;
    return fill === undefined ? Effect.void : Fiber.interrupt(fill);
  });
  const fillDeferredPullRequests = Effect.fnUntraced(function* (
    source: DeferredShellSnapshot,
    applied: OrchestrationV2ShellSnapshot,
  ) {
    yield* cancelActiveFill;
    if (source.loadPullRequests === undefined) return;
    const arrivedRows = new Set(applied.threads);
    const arrivedIds = new Set(source.snapshot.threads.map((thread) => thread.id));
    pendingLinkRows = new Set(applied.threads.filter((thread) => arrivedIds.has(thread.id)));
    activeFill = yield* source.loadPullRequests.pipe(
      Effect.flatMap((linksByThreadId) =>
        writeFilledLinks(linksByThreadId, arrivedRows, arrivedIds),
      ),
      Effect.forkIn(stateScope),
    );
  });
  const writeFilledLinks = Effect.fnUntraced(
    function* (
      linksByThreadId: ReadonlyMap<ThreadId, ReadonlyArray<ThreadPullRequestLink>>,
      arrivedRows: ReadonlySet<OrchestrationV2ThreadShell>,
      arrivedIds: ReadonlySet<ThreadId>,
    ) {
      const filled = yield* SubscriptionRef.modify(
        state,
        (current): [Option.Option<OrchestrationV2ShellSnapshot>, ShellState] => {
          if (Option.isNone(current.snapshot)) return [Option.none(), current];
          const snapshot = current.snapshot.value;
          let changed = false;
          const threads = snapshot.threads.map((thread) => {
            if (!arrivedRows.has(thread) || !arrivedIds.has(thread.id)) return thread;
            const links = linksByThreadId.get(thread.id);
            if (sameThreadPullRequests(thread.pullRequests, links)) return thread;
            changed = true;
            if (links === undefined) {
              const { pullRequests: _previous, ...row } = thread;
              return row;
            }
            return { ...thread, pullRequests: links };
          });
          if (!changed) return [Option.none(), current];
          const next = { ...snapshot, threads };
          return [Option.some(next), { ...current, snapshot: Option.some(next) }];
        },
      );
      pendingLinkRows = new Set();
      const live = yield* Ref.get(latestLive);
      if (Option.isNone(live)) return;
      const latest = Option.isSome(filled) ? filled.value : live.value.snapshot;
      yield* Ref.set(latestLive, Option.some({ snapshot: latest, origin: live.value.origin }));
      yield* Queue.offer(persistence, latest);
    },
    (effect) => snapshotWriteLock.withPermit(effect),
  );
  if (Option.isSome(cached) && Option.isSome(cachedSnapshot)) {
    yield* fillDeferredPullRequests(cached.value, cachedSnapshot.value);
  }

  const applyHttpSnapshot = Effect.fnUntraced(function* (
    loaded: DeferredSnapshot<Snapshot> & { readonly projectIdentities?: string | undefined },
    identity: ShellOriginIdentity | null,
  ) {
    const deferred = loaded;
    yield* cancelActiveFill;
    const previous = yield* SubscriptionRef.get(state);
    const snapshot = reuseUnchangedThreadShells(
      Option.getOrNull(previous.snapshot),
      deferred.snapshot,
    );
    const pendingLinkIds = new Set(
      deferred.loadPullRequests === undefined
        ? []
        : deferred.snapshot.threads.map((thread) => thread.id),
    );
    yield* snapshotWriteLock.withPermit(
      applyLocked([{ kind: "snapshot", snapshot }], identity, pendingLinkIds),
    );
    const current = yield* SubscriptionRef.get(state);
    if (Option.isSome(current.snapshot)) {
      yield* fillDeferredPullRequests(deferred, current.snapshot.value);
    }
  }, Effect.uninterruptible);

  /**
   * One request to the HTTP shell route. Held rows that may resume are named, so the server
   * answers that they still can, in a few bytes, or sends the snapshot that replaces them.
   */
  const loadOverHttp = Effect.fn("ShellState.loadOverHttp")(function* (
    prepared: Prepared,
    identity: ShellOriginIdentity | null,
  ) {
    const held = yield* SubscriptionRef.get(state);
    const resumeFrom =
      Option.isSome(held.snapshot) &&
      canResumeFrom(yield* Ref.get(origin), identity, yield* Clock.currentTimeMillis)
        ? held.snapshot.value.snapshotSequence
        : undefined;
    // HTTP and the socket must agree, or omitted children would return through the socket.
    const answer = yield* snapshotLoader.load(prepared, {
      omitIdleSubagents: identity?.omitIdleSubagents === true,
      omitOlderSettled: identity?.omitOlderSettled === true,
      ...(resumeFrom === undefined ? {} : { resumeFrom }),
    });
    if (Option.isNone(answer)) return { kind: "failed" } satisfies HttpShellOutcome;
    if ("resumable" in answer.value) return { kind: "resumable" } satisfies HttpShellOutcome;
    yield* applyHttpSnapshot(answer.value, identity);
    return {
      kind: "snapshot",
      projectIdentities: answer.value.projectIdentities,
    } satisfies HttpShellOutcome;
  });

  // A server whose descriptor names its shell flags is asked for the shell as soon as the
  // connection is prepared, while the socket opens and the config downloads. The subscription
  // claims that load, and reloads when the live config disagrees with the descriptor.
  const earlyLoad = yield* SynchronizedRef.make<EarlyShellLoad<Prepared> | null>(null);
  const useEarlyLoad = (prepared: Prepared | null, claim: boolean) =>
    SynchronizedRef.modifyEffect(
      earlyLoad,
      Effect.fnUntraced(function* (current) {
        // A rotated credential replaces the prepared connection of a session that stays up.
        if (current !== null && prepared !== null && sameConnection(current.prepared, prepared)) {
          const next = { ...current, prepared, claimed: current.claimed || claim };
          // A claimed load that still runs is handed out again. A second request could
          // answer first, and this one would then replace its rows under a passed cursor.
          const done = current.fiber.pollUnsafe() !== undefined;
          return [current.claimed && done ? null : current, next] as const;
        }
        if (current !== null) yield* Fiber.interrupt(current.fiber);
        const identity = descriptorShellIdentity(
          prepared === null ? undefined : ports.descriptor(prepared),
        );
        if (prepared === null || identity === null) return [null, null] as const;
        // Items a closed session still has in flight must not land on the rows this loads.
        yield* Ref.set(activeSubscription, null);
        const fiber = yield* loadOverHttp(prepared, identity).pipe(Effect.forkIn(stateScope));
        const next: EarlyShellLoad<Prepared> = { prepared, identity, fiber, claimed: claim };
        return [next, next] as const;
      }),
    ).pipe(
      // Covers the store too. A cancel that lands during the wait above would otherwise take
      // effect before the store, and the load just started would run on with no record.
      Effect.uninterruptible,
    );
  /**
   * The subscription waits for the early load, so its answer is applied before the socket
   * moves the rows on. Held rows that can resume wait a limited time only: after that the
   * load is ended, so a late answer applies nothing, and the socket resumes them.
   */
  const awaitEarlyLoad = Effect.fnUntraced(function* (
    early: EarlyShellLoad<Prepared>,
    identity: ShellOriginIdentity | null,
  ) {
    const resumable =
      Option.isSome((yield* SubscriptionRef.get(state)).snapshot) &&
      canResumeFrom(yield* Ref.get(origin), identity, yield* Clock.currentTimeMillis);
    if (!resumable) return yield* Fiber.await(early.fiber);
    const answered = yield* Fiber.await(early.fiber).pipe(Effect.timeoutOption(EARLY_LOAD_GRACE));
    if (Option.isSome(answered)) return answered.value;
    // Returns after an answer that is being applied has finished, so the cursor below is read
    // from rows that no longer change under it.
    yield* Fiber.interrupt(early.fiber);
    return yield* Fiber.await(early.fiber);
  });

  yield* SubscriptionRef.changes(supervisor.prepared).pipe(
    // Reads the connection of this moment: a change handled late must not start a load for a
    // connection that ended, which would also drop the items of the session that replaced it.
    Stream.runForEach(() =>
      SubscriptionRef.get(supervisor.prepared).pipe(
        Effect.flatMap((prepared) => useEarlyLoad(Option.getOrNull(prepared), false)),
      ),
    ),
    Effect.forkScoped,
  );

  const resubscriptions = Stream.merge(Stream.fromQueue(reloadRequests), ports.wakeups);

  yield* setSynchronizing;
  yield* Effect.forkScoped(
    ports
      .subscribe(
        Effect.fn("ShellState.makeSubscribeInput")(function* (session) {
          const identity = yield* session.initialConfig.pipe(
            Effect.map((config) => shellIdentity(config.environment, config)),
            Effect.orElseSucceed(() => null),
          );
          const { omitIdleSubagents, omitOlderSettled } = identity ?? {
            omitIdleSubagents: false,
            omitOlderSettled: false,
          };
          const early = yield* useEarlyLoad(
            Option.getOrNull(yield* SubscriptionRef.get(supervisor.prepared)),
            true,
          );
          const earlyExit = early === null ? null : yield* awaitEarlyLoad(early, identity);
          // Rows the descriptor's flags or build loaded are not kept when the live config differs:
          // their origin then cannot resume, so the load below replaces them.
          let loaded =
            early !== null &&
            earlyExit !== null &&
            Exit.isSuccess(earlyExit) &&
            identity !== null &&
            sameShellIdentity(early.identity, identity)
              ? earlyExit.value
              : null;
          yield* Ref.set(activeSubscription, { session, identity });
          yield* Ref.set(awaitingCompletion, true);
          yield* setSynchronizing;

          // Rows from a recent server snapshot with the same omissions and server build resume
          // from their cursor, in memory or from the cache. Anything else reloads the HTTP
          // snapshot so a valid cursor cannot preserve stale or incomplete data. A `resumable`
          // answer is checked again too: the rows can pass their age limit while the socket opens.
          const resumingHeldRows =
            loaded?.kind !== "snapshot" &&
            Option.isSome((yield* SubscriptionRef.get(state)).snapshot) &&
            canResumeFrom(yield* Ref.get(origin), identity, yield* Clock.currentTimeMillis);
          if (!resumingHeldRows && loaded === null) {
            const prepared = yield* SubscriptionRef.get(supervisor.prepared).pipe(
              Effect.flatMap(
                Option.match({
                  onSome: Effect.succeed,
                  onNone: () =>
                    SubscriptionRef.changes(supervisor.prepared).pipe(
                      Stream.filter(Option.isSome),
                      Stream.map((value) => value.value),
                      Stream.runHead,
                      Effect.map(Option.getOrThrow),
                    ),
                }),
              ),
            );
            loaded = yield* loadOverHttp(prepared, identity);
          }

          const current = yield* SubscriptionRef.get(state);
          const omission = {
            ...(omitIdleSubagents ? { omitIdleSubagents: true as const } : {}),
            ...(omitOlderSettled ? { omitOlderSettled: true as const } : {}),
          };
          if (
            Option.isNone(current.snapshot) ||
            !(resumingHeldRows || loaded?.kind === "snapshot")
          ) {
            return { ...omission, requestCompletionMarker: true as const };
          }
          return {
            afterSequence: current.snapshot.value.snapshotSequence,
            // Only rows the client already held may be refused; a cursor from the snapshot just
            // loaded falls back to the socket snapshot, so a refusal cannot loop.
            ...(resumingHeldRows ? { httpSnapshotFallback: true as const } : {}),
            // No stream item has touched the snapshot just loaded, so its identities still hold.
            ...(loaded?.kind === "snapshot" && loaded.projectIdentities !== undefined
              ? { knownProjectIdentities: loaded.projectIdentities }
              : {}),
            ...omission,
            requestCompletionMarker: true as const,
          };
        }),
        {
          // A defect parks the stream, so resubscribe after a backoff rather than wait for a wakeup.
          onDefect: (cause) =>
            setStreamError(Cause.squash(cause)).pipe(
              Effect.andThen(Effect.sleep(subscriptionRetryDelay("250 millis", defectRetries++))),
              Effect.andThen(Queue.offer(reloadRequests, undefined)),
            ),
          onExpectedFailure: (cause) => setStreamError(Cause.squash(cause)),
          retryExpectedFailureAfter: "250 millis",
          resubscribe: resubscriptions,
        },
      )
      .pipe(
        Stream.runForEachArray((entries) =>
          applyItems(entries).pipe(
            Effect.andThen(
              Effect.sync(() => {
                defectRetries = 0;
              }),
            ),
          ),
        ),
      ),
  );
  yield* ports.connectionChanges.pipe(
    Stream.runForEach((connectionState) => {
      switch (connectionState) {
        case "synchronizing":
          return setSynchronizing;
        case "disconnected":
          return setDisconnected;
        case "ready":
          return setReady;
      }
    }),
    Effect.forkScoped,
  );

  return state;
});
