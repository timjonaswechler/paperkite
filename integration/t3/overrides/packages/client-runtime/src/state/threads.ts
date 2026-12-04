import { boundedSnapshotProjection } from "@t3tools/shared/orchestrationV2BoundedSnapshot";
import { pendingBackgroundTurnItems } from "@t3tools/shared/orchestrationV2PendingBackgroundWork";
import { applyOrchestrationV2ProjectionEvent } from "./orchestrationV2Projection.ts";
import type {
  OrchestrationV2ThreadProjection,
  OrchestrationV2DomainEvent,
} from "@t3tools/contracts";
import type {
  EnvironmentId as EnvironmentIdType,
  ThreadId as ThreadIdType,
} from "@t3tools/contracts";
import { ORCHESTRATION_V2_WS_METHODS } from "@t3tools/contracts";
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";
import * as Stream from "effect/Stream";
import * as SubscriptionRef from "effect/SubscriptionRef";
import { HttpClient } from "effect/http";
import { Atom } from "effect/reactivity";
import { observeServerTime } from "../clock.ts";
import * as ManagedRelay from "../relay/managedRelay.ts";
import * as RemoteAuthorization from "../authorization/service.ts";
import * as EnvironmentRegistry from "../connection/registry.ts";
import { connectionProjectionPhase } from "../connection/model.ts";
import * as EnvironmentSupervisor from "../connection/supervisor.ts";
import * as ConnectionWakeups from "../connection/wakeups.ts";
import * as Persistence from "../platform/persistence.ts";
import { isAuthorizationFailure, request, subscribeDynamicWithInput } from "../rpc/client.ts";
import { parseThreadKey, threadKey } from "./entities.ts";
import { THREAD_SNAPSHOT_IDLE_TTL_MS } from "./threadRetention.ts";
import { followStreamInEnvironment } from "./runtime.ts";
import * as ThreadHistoryController from "./threadHistoryController.ts";
import { fetchEnvironmentThreadHistoryPage } from "./threadHistoryHttp.ts";
import * as ThreadSnapshotLoader from "./threadSnapshotHttp.ts";
import { makeThreadRequestsResolvedAnnouncer } from "./threadRequests.ts";
import { EMPTY_ENVIRONMENT_THREAD_STATE } from "./threadState.ts";
import {
  makeThreadState,
  cachedThreadState,
  type ThreadResumeCache,
} from "../core/threadRuntime.ts";

export const makeEnvironmentThreadState = Effect.fn("EnvironmentThreadState.make")(function* (
  threadId: ThreadIdType,
  resumeCache?: ThreadResumeCache<OrchestrationV2ThreadProjection>,
) {
  const supervisor = yield* EnvironmentSupervisor.EnvironmentSupervisor;
  const cache = yield* Persistence.EnvironmentCacheStore;
  const signer = yield* Effect.serviceOption(ManagedRelay.ManagedRelayDpopSigner);
  const remoteAuthorization = yield* Effect.serviceOption(
    RemoteAuthorization.RemoteEnvironmentAuthorization,
  );
  const snapshotLoader = yield* ThreadSnapshotLoader.ThreadSnapshotLoader;
  const history = yield* Effect.serviceOption(ThreadHistoryController.ThreadHistoryController);
  const httpClient = yield* Effect.serviceOption(HttpClient.HttpClient);
  const wakeups = yield* Effect.serviceOption(ConnectionWakeups.ConnectionWakeups);
  const environmentId = supervisor.target.environmentId;
  return yield* makeThreadState<
    import("../connection/model.ts").PreparedConnection,
    import("../rpc/session.ts").RpcSession,
    OrchestrationV2ThreadProjection,
    OrchestrationV2DomainEvent
  >(
    {
      cache: {
        loadThread: (id) => cache.loadThread(environmentId, id),
        saveThread: (snapshot) => cache.saveThread(environmentId, snapshot),
        removeThread: (id) => cache.removeThread(environmentId, id),
      },
      prepared: supervisor.prepared,
      connectionChanges: SubscriptionRef.changes(supervisor.state).pipe(
        Stream.map(connectionProjectionPhase),
      ),
      wakeups: Option.match(wakeups, {
        onNone: () => Stream.never,
        onSome: (service) =>
          service.changes.pipe(Stream.filter(ConnectionWakeups.shouldResubscribeAfterWakeup)),
      }),
      snapshotLoader,
      history:
        Option.isSome(history) && Option.isSome(httpClient)
          ? Option.some({
              register: (id, handler) =>
                history.value
                  .register(environmentId, id, handler)
                  .pipe(Effect.map((registration) => history.value.unregister(registration))),
              fetchPage: (input) =>
                fetchEnvironmentThreadHistoryPage({ ...input, signer, remoteAuthorization }).pipe(
                  Effect.provideService(HttpClient.HttpClient, httpClient.value),
                ),
            })
          : Option.none(),
      subscribe: (makeInput, options) =>
        subscribeDynamicWithInput(
          ORCHESTRATION_V2_WS_METHODS.subscribeThread,
          makeInput,
          options,
        ).pipe(Stream.provideService(EnvironmentSupervisor.EnvironmentSupervisor, supervisor)),
      initialConfig: (session) => session.initialConfig,
      getTurnItem: (itemId) =>
        request(ORCHESTRATION_V2_WS_METHODS.getTurnItem, { threadId, itemId }).pipe(
          Effect.provideService(EnvironmentSupervisor.EnvironmentSupervisor, supervisor),
        ),
      restoreSnapshot: boundedSnapshotProjection,
      applyEvent: applyOrchestrationV2ProjectionEvent,
      pendingBackgroundItems: pendingBackgroundTurnItems,
      announceRequests: makeThreadRequestsResolvedAnnouncer(environmentId, threadId),
      observeServerTime: (server, received) => observeServerTime(environmentId, server, received),
      isAuthorizationFailure,
    },
    threadId,
    resumeCache,
  );
});

function threadStateChanges(
  environmentId: EnvironmentIdType,
  threadId: ThreadIdType,
  resumeCache?: ThreadResumeCache<OrchestrationV2ThreadProjection>,
) {
  return followStreamInEnvironment(
    environmentId,
    Stream.unwrap(
      makeEnvironmentThreadState(threadId, resumeCache).pipe(Effect.map(SubscriptionRef.changes)),
    ),
  );
}

export function createEnvironmentThreadStateAtoms<R, E>(
  runtime: Atom.AtomRuntime<
    | EnvironmentRegistry.EnvironmentRegistry
    | Persistence.EnvironmentCacheStore
    | ThreadSnapshotLoader.ThreadSnapshotLoader
    | R,
    E
  >,
) {
  // Cache definitions must outlive collectible live-atom definitions. The
  // registry retains these nodes without retaining environment or RPC scopes.
  const resumeFamily = Atom.family((key: string) =>
    Atom.make((): ThreadResumeCache<OrchestrationV2ThreadProjection> => ({
      snapshot: undefined,
      owner: undefined,
    })).pipe(
      Atom.setIdleTTL(THREAD_SNAPSHOT_IDLE_TTL_MS),
      Atom.withLabel(`environment-thread-resume:${key}`),
    ),
  );
  const family = Atom.family((key: string) => {
    const { environmentId, threadId } = parseThreadKey(key);
    const resumeAtom = resumeFamily(key);
    return runtime
      .atom(
        (get) => {
          get.mount(resumeAtom);
          const resume = get.once(resumeAtom);
          const live = threadStateChanges(environmentId, threadId, resume);
          return resume.snapshot === undefined
            ? live
            : Stream.concat(Stream.succeed(cachedThreadState(resume.snapshot.state)), live);
        },
        {
          initialValue: EMPTY_ENVIRONMENT_THREAD_STATE,
        },
      )
      .pipe(Atom.setIdleTTL(0), Atom.withLabel(`environment-thread-state:${key}`));
  });

  return {
    stateAtom: (environmentId: EnvironmentIdType, threadId: ThreadIdType) =>
      family(threadKey({ environmentId, threadId })),
  };
}

export * from "./archivedThreads.ts";
export * from "./checkpointDiff.ts";
export * as BoundedThreadSnapshotLoader from "./boundedThreadSnapshotHttp.ts";
export * as ThreadHistoryController from "./threadHistoryController.ts";
export type { ThreadHistoryLoadEarlierResult } from "./threadHistoryController.ts";
export * from "./threadHistoryMerge.ts";
export * from "./threadSnapshotHttp.ts";
export * from "./composerPathSearch.ts";
export * from "./threadCommands.ts";
export * from "./threadFeedback.ts";
export * from "./threadDetail.ts";
export * from "./threadFamilies.ts";
export * from "./olderSettledThreads.ts";
export * from "./threadShell.ts";
export * from "./threadState.ts";
export * from "./threadTagFilter.ts";
