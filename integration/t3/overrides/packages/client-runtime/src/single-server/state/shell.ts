import { observeServerTime } from "../clock.ts";
import type { OrchestrationV2ShellSnapshot } from "@t3tools/contracts/single-server";
import type { PreparedConnection } from "../model.ts";
import { ORCHESTRATION_V2_WS_METHODS } from "@t3tools/contracts";
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";
import * as Stream from "effect/Stream";
import * as SubscriptionRef from "effect/SubscriptionRef";
import { AsyncResult, Atom } from "effect/reactivity";
import {
  makeShellState as makeCoreShellState,
  EMPTY_SHELL_STATE as CORE_EMPTY_SHELL_STATE,
} from "../../core/shellRuntime.ts";
import { ConnectionWakeups, ServerConnection, SessionOwner } from "../connection.ts";
import { connectionProjectionPhase } from "../model.ts";
import { ServerCacheStore } from "../platform/persistence.ts";
import { subscribeDynamicWithSession, type RpcStreamFailure } from "../rpc.ts";
import type { RpcSession } from "../session.ts";
import { followStream } from "./runtime.ts";
import { ShellSnapshotLoader as SnapshotLoader } from "./snapshotHttp.ts";
export type { ShellStatus } from "../../core/shellRuntime.ts";
export type ShellState =
  import("../../core/shellRuntime.ts").ShellState<OrchestrationV2ShellSnapshot>;
export const EMPTY_SHELL_STATE: ShellState = {
  ...CORE_EMPTY_SHELL_STATE,
  snapshot: Option.none<OrchestrationV2ShellSnapshot>(),
};
export * from "./models.ts";
export * as ShellSnapshotLoader from "./shellSnapshotHttp.ts";
const makeShellState = Effect.fn("ServerShellState.make")(function* () {
  const owner = yield* SessionOwner;
  const cache = yield* ServerCacheStore;
  const snapshotLoader = yield* SnapshotLoader;
  const wakeups = yield* ConnectionWakeups;
  return yield* makeCoreShellState<
    PreparedConnection,
    OrchestrationV2ShellSnapshot,
    Effect.Error<ReturnType<ServerCacheStore["Service"]["loadShell"]>>,
    Effect.Error<RpcSession["initialConfig"]>,
    RpcStreamFailure<typeof ORCHESTRATION_V2_WS_METHODS.subscribeShell>
  >({
    cache: {
      loadShell: () =>
        cache
          .loadShell()
          .pipe(Effect.map(Option.map(({ origin, ...snapshot }) => ({ snapshot, origin })))),
      saveShell: cache.saveShell,
    },
    snapshotLoader: {
      load: (prepared, options) =>
        snapshotLoader
          .load(prepared, options)
          .pipe(
            Effect.map(
              Option.map((answer) =>
                "resumable" in answer
                  ? answer
                  : { snapshot: answer, projectIdentities: answer.projectIdentities },
              ),
            ),
          ),
    },
    prepared: owner.prepared,
    descriptor: (prepared) => prepared.descriptor,
    sameConnection: (left, right) =>
      left.httpUrl === right.httpUrl &&
      left.socketUrl === right.socketUrl &&
      left.descriptor === right.descriptor,
    connectionChanges: SubscriptionRef.changes(owner.state).pipe(
      Stream.map(connectionProjectionPhase),
    ),
    wakeups: wakeups.changes,
    subscribe: (makeInput, options) =>
      subscribeDynamicWithSession(
        ORCHESTRATION_V2_WS_METHODS.subscribeShell,
        makeInput,
        options,
      ).pipe(Stream.provideService(SessionOwner, owner)),
    observeServerTime,
  });
});
export function createShellAtoms<R, E>(
  runtime: Atom.AtomRuntime<ServerConnection | ServerCacheStore | SnapshotLoader | R, E>,
) {
  const stateAtom = runtime.atom(
    followStream(Stream.unwrap(makeShellState().pipe(Effect.map(SubscriptionRef.changes)))),
    { initialValue: EMPTY_SHELL_STATE },
  );
  const stateValueAtom = Atom.make((get) =>
    AsyncResult.getOrElse(get(stateAtom), () => EMPTY_SHELL_STATE),
  );
  const statusAtom = Atom.make((get) => get(stateValueAtom).status);
  const hasSnapshotAtom = Atom.make((get) => Option.isSome(get(stateValueAtom).snapshot));
  return { stateAtom, stateValueAtom, statusAtom, hasSnapshotAtom };
}
