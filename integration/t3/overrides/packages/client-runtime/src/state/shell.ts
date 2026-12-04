import type { OrchestrationV2ShellSnapshot } from "@t3tools/contracts";
import { ORCHESTRATION_V2_WS_METHODS } from "@t3tools/contracts";
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";
import * as Stream from "effect/Stream";
import * as SubscriptionRef from "effect/SubscriptionRef";
import { observeServerTime } from "../clock.ts";
import { connectionProjectionPhase, type PreparedConnection } from "../connection/model.ts";
import * as EnvironmentSupervisor from "../connection/supervisor.ts";
import * as ConnectionWakeups from "../connection/wakeups.ts";
import * as Persistence from "../platform/persistence.ts";
import { subscribeDynamicWithSession } from "../rpc/client.ts";
import * as ShellSnapshotLoader from "./shellSnapshotHttp.ts";
import { makeShellState } from "../core/shellRuntime.ts";
import { EMPTY_SHELL_STATE as CORE_EMPTY_SHELL_STATE } from "../core/shellRuntime.ts";
export type EnvironmentShellState =
  import("../core/shellRuntime.ts").ShellState<OrchestrationV2ShellSnapshot>;
export const EMPTY_SHELL_STATE: EnvironmentShellState = {
  ...CORE_EMPTY_SHELL_STATE,
  snapshot: Option.none<OrchestrationV2ShellSnapshot>(),
};
export type { ShellStatus as EnvironmentShellStatus } from "../core/shellRuntime.ts";

export const makeEnvironmentShellState = Effect.fn("EnvironmentShellState.make")(function* () {
  const supervisor = yield* EnvironmentSupervisor.EnvironmentSupervisor;
  const cache = yield* Persistence.EnvironmentCacheStore;
  const snapshotLoader = yield* ShellSnapshotLoader.ShellSnapshotLoader;
  const wakeups = yield* Effect.serviceOption(ConnectionWakeups.ConnectionWakeups);
  const environmentId = supervisor.target.environmentId;
  return yield* makeShellState<PreparedConnection, OrchestrationV2ShellSnapshot>({
    cache: {
      loadShell: () =>
        cache.loadShell(environmentId).pipe(
          Effect.map(
            Option.map(({ origin, loadPullRequests, ...snapshot }) => ({
              snapshot,
              origin,
              loadPullRequests,
            })),
          ),
        ),
      saveShell: (snapshot, origin) => cache.saveShell(environmentId, snapshot, origin),
    },
    prepared: supervisor.prepared,
    descriptor: (prepared) => prepared.descriptor,
    sameConnection: (left, right) =>
      (Object.keys({ ...left, ...right }) as Array<keyof PreparedConnection>).every(
        (key) => key === "httpAuthorization" || left[key] === right[key],
      ),
    snapshotLoader: {
      load: (prepared, options) =>
        snapshotLoader.load(prepared, options).pipe(
          Effect.map(
            Option.map((answer) => {
              if ("resumable" in answer) return answer;
              const { projectIdentities, loadPullRequests, ...snapshot } = answer;
              return { snapshot, projectIdentities, loadPullRequests };
            }),
          ),
        ),
    },
    connectionChanges: SubscriptionRef.changes(supervisor.state).pipe(
      Stream.map(connectionProjectionPhase),
    ),
    wakeups: Option.match(wakeups, {
      onNone: () => Stream.never,
      onSome: (service) =>
        service.changes.pipe(Stream.filter(ConnectionWakeups.shouldResubscribeAfterWakeup)),
    }),
    subscribe: (makeInput, options) =>
      subscribeDynamicWithSession(
        ORCHESTRATION_V2_WS_METHODS.subscribeShell,
        makeInput,
        options,
      ).pipe(Stream.provideService(EnvironmentSupervisor.EnvironmentSupervisor, supervisor)),
    observeServerTime: (server, received) => observeServerTime(environmentId, server, received),
  });
});

export * from "./models.ts";
export * from "./shellReducer.ts";
export * from "./shellPullRequests.ts";
export * as ShellSnapshotLoader from "./shellSnapshotHttp.ts";
export * from "./snapshots.ts";
export * from "./steadyShells.ts";
