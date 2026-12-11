import type { ThreadState } from "@t3tools/client-runtime/single-server/state/threads";
import { type OrchestrationV2ThreadShell, type ThreadId } from "@t3tools/contracts/single-server";
import * as Option from "effect/Option";
import { AsyncResult, Atom } from "effect/reactivity";
import { arrayElementsEqual } from "./collections";
const isRunning = (status: string) =>
  status === "preparing" || status === "queued" || status === "starting" || status === "running";

type KeptThreads = ReadonlySet<ThreadId>;

function isDetailDone<E>(result: AsyncResult.AsyncResult<ThreadState, E>): boolean {
  if (!AsyncResult.isSuccess(result)) return true;
  const { status, data, error } = result.value;
  if (status === "deleted" || Option.isSome(error)) return true;
  return (
    status === "live" &&
    !Option.exists(data, (thread) => thread.runs.some((run) => isRunning(run.status)))
  );
}

/** Keeps stopped threads mounted until their independent detail stream is live and also reports stopped. */
export function createRunningThreadKeepAliveAtom<E>(input: {
  readonly threadsAtom: Atom.Atom<ReadonlyArray<Pick<OrchestrationV2ThreadShell, "id" | "status">>>;
  readonly stateAtom: (threadId: ThreadId) => Atom.Atom<AsyncResult.AsyncResult<ThreadState, E>>;
}) {
  const runningThreadIdsAtom = (() => {
    let previous: ReadonlyArray<ThreadId> = [];
    return Atom.make((get) => {
      const running = get(input.threadsAtom).flatMap((thread) =>
        isRunning(thread.status) ? [thread.id] : [],
      );
      if (arrayElementsEqual(previous, running)) return previous;
      previous = running;
      return running;
    }).pipe(Atom.withLabel("web-running-thread-ids"));
  })();

  return Atom.make((get): KeptThreads => {
    const previous = Option.getOrUndefined(get.self<KeptThreads>());
    const threadIds = new Set(get(runningThreadIdsAtom));
    for (const threadId of previous ?? []) {
      if (threadIds.has(threadId)) continue;
      const stateAtom = input.stateAtom(threadId);
      // A get dependency would hold stopped streams open until another change rebuilds this atom.
      if (isDetailDone(get.once(stateAtom))) continue;
      threadIds.add(threadId);
      get.subscribe(stateAtom, (state) => {
        if (isDetailDone(state)) get.refreshSelf();
      });
    }
    for (const threadId of threadIds) get.mount(input.stateAtom(threadId));
    return threadIds;
  }).pipe(Atom.withLabel("web-running-thread-keep-alive"));
}
