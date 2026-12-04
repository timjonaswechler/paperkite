import { observeServerTime } from "../clock.ts";
import { boundedSnapshotProjection } from "@t3tools/shared/orchestrationV2BoundedSnapshot";
import { pendingBackgroundTurnItems } from "@t3tools/shared/orchestrationV2PendingBackgroundWork";
import { applyOrchestrationV2ProjectionEvent } from "./orchestrationV2Projection.ts";
import type {
  OrchestrationV2ThreadProjection,
  OrchestrationV2DomainEvent,
} from "@t3tools/contracts/single-server";
import { ORCHESTRATION_V2_WS_METHODS, type ThreadId } from "@t3tools/contracts";
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";
import * as Stream from "effect/Stream";
import * as SubscriptionRef from "effect/SubscriptionRef";
import { HttpClient } from "effect/http";
import { Atom } from "effect/reactivity";
import {
  makeThreadState as makeCoreThreadState,
  cachedThreadState,
  type ThreadResumeCache,
} from "../../core/threadRuntime.ts";
import { EMPTY_THREAD_STATE as CORE_EMPTY_THREAD_STATE } from "../../core/threadState.ts";
import { THREAD_SNAPSHOT_IDLE_TTL_MS } from "../../state/threadRetention.ts";
import { ConnectionWakeups, ServerConnection, SessionOwner } from "../connection.ts";
import { connectionProjectionPhase, type PreparedConnection } from "../model.ts";
import { ServerCacheStore } from "../platform/persistence.ts";
import {
  request,
  subscribeDynamicWithInput,
  type RpcSession,
  type RpcStreamFailure,
} from "../rpc.ts";
import { followStream } from "./runtime.ts";
import { ThreadSnapshotLoader, fetchThreadHistoryPage } from "./snapshotHttp.ts";
import * as History from "./threadHistoryController.ts";
import { announceThreadRequestsResolved } from "./thread-requests.ts";
export { threadErrorText } from "../../core/threadRuntime.ts";
export {
  codexFeedbackMessage,
  codexFeedbackNotice,
  parseCodexFeedbackCommand,
  submitCodexFeedback,
  type CodexFeedbackSubmission,
} from "../../state/threadFeedback.ts";
export interface ComposerPathSearchTarget {
  readonly cwd: string | null;
  readonly query: string | null;
}
export interface OlderSettledScope {
  readonly projectIds: ReadonlyArray<import("@t3tools/contracts").ProjectId> | null;
}
export type ThreadState =
  import("../../core/threadState.ts").ThreadState<OrchestrationV2ThreadProjection>;
export const EMPTY_THREAD_STATE: ThreadState = {
  ...CORE_EMPTY_THREAD_STATE,
  data: Option.none<OrchestrationV2ThreadProjection>(),
};
export type { ThreadStatus } from "../../core/threadState.ts";
export * from "../../core/threadHistoryMerge.ts";
export * as ThreadHistoryController from "./threadHistoryController.ts";
export type { ThreadHistoryLoadEarlierResult } from "./threadHistoryController.ts";
export * as BoundedThreadSnapshotLoader from "./boundedThreadSnapshotHttp.ts";
export { ThreadSnapshotLoader } from "./snapshotHttp.ts";
const makeThreadState = Effect.fn("ServerThreadState.make")(function* (
  threadId: ThreadId,
  resumeCache?: ThreadResumeCache<OrchestrationV2ThreadProjection>,
) {
  const owner = yield* SessionOwner;
  const cache = yield* ServerCacheStore;
  const snapshotLoader = yield* ThreadSnapshotLoader;
  const history = yield* Effect.serviceOption(History.ThreadHistoryController);
  const httpClient = yield* Effect.serviceOption(HttpClient.HttpClient);
  const wakeups = yield* ConnectionWakeups;
  return yield* makeCoreThreadState<
    PreparedConnection,
    RpcSession,
    OrchestrationV2ThreadProjection,
    OrchestrationV2DomainEvent,
    Effect.Error<ReturnType<typeof fetchThreadHistoryPage>>,
    RpcStreamFailure<typeof ORCHESTRATION_V2_WS_METHODS.subscribeThread>,
    Effect.Error<RpcSession["initialConfig"]>,
    Effect.Error<ReturnType<typeof request<typeof ORCHESTRATION_V2_WS_METHODS.getTurnItem>>>
  >(
    {
      cache,
      prepared: owner.prepared,
      snapshotLoader,
      connectionChanges: SubscriptionRef.changes(owner.state).pipe(
        Stream.map(connectionProjectionPhase),
      ),
      wakeups: wakeups.changes,
      history:
        Option.isSome(history) && Option.isSome(httpClient)
          ? Option.some({
              register: (id, handler) =>
                history.value
                  .register(id, handler)
                  .pipe(Effect.map((registration) => history.value.unregister(registration))),
              fetchPage: (input) =>
                fetchThreadHistoryPage(input).pipe(
                  Effect.provideService(HttpClient.HttpClient, httpClient.value),
                ),
            })
          : Option.none(),
      subscribe: (makeInput, options) =>
        subscribeDynamicWithInput(
          ORCHESTRATION_V2_WS_METHODS.subscribeThread,
          makeInput,
          options,
        ).pipe(Stream.provideService(SessionOwner, owner)),
      initialConfig: (session) => session.initialConfig,
      getTurnItem: (itemId) =>
        request(ORCHESTRATION_V2_WS_METHODS.getTurnItem, { threadId, itemId }).pipe(
          Effect.provideService(SessionOwner, owner),
        ),
      restoreSnapshot: boundedSnapshotProjection,
      applyEvent: applyOrchestrationV2ProjectionEvent,
      pendingBackgroundItems: pendingBackgroundTurnItems,
      announceRequests: announceThreadRequestsResolved(threadId),
      observeServerTime,
      isAuthorizationFailure: () => false,
    },
    threadId,
    resumeCache,
  );
});
export function createThreadStateAtoms<R, E>(
  runtime: Atom.AtomRuntime<ServerConnection | ServerCacheStore | ThreadSnapshotLoader | R, E>,
) {
  const resumeFamily = Atom.family((threadId: ThreadId) =>
    Atom.make((): ThreadResumeCache<OrchestrationV2ThreadProjection> => ({
      snapshot: undefined,
      owner: undefined,
    })).pipe(
      Atom.setIdleTTL(THREAD_SNAPSHOT_IDLE_TTL_MS),
      Atom.withLabel(`thread-resume:${threadId}`),
    ),
  );
  const family = Atom.family((threadId: ThreadId) =>
    runtime
      .atom(
        (get) => {
          const retained = resumeFamily(threadId);
          get.mount(retained);
          const resume = get.once(retained);
          const live = followStream(
            Stream.unwrap(
              makeThreadState(threadId, resume).pipe(Effect.map(SubscriptionRef.changes)),
            ),
          );
          return resume.snapshot === undefined
            ? live
            : Stream.concat(Stream.succeed(cachedThreadState(resume.snapshot.state)), live);
        },
        { initialValue: EMPTY_THREAD_STATE },
      )
      .pipe(Atom.setIdleTTL(0), Atom.withLabel(`thread-state:${threadId}`)),
  );
  return { stateAtom: family };
}
