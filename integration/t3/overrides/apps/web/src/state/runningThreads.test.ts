import {
  EMPTY_THREAD_STATE,
  type ThreadState,
} from "@t3tools/client-runtime/single-server/state/threads";
import { ThreadId } from "@t3tools/contracts";
import { AsyncResult, Atom, AtomRegistry } from "effect/reactivity";
import { expect, it } from "vite-plus/test";
import { createRunningThreadKeepAliveAtom } from "./runningThreads";

it("keeps stopped shell rows mounted until their independent detail stream catches up", () => {
  const tasks: Array<() => void> = [];
  const registry = AtomRegistry.make({
    scheduleTask: (task) => {
      tasks.push(task);
      return () => {};
    },
  });
  const flush = () => {
    for (let task = tasks.shift(); task !== undefined; task = tasks.shift()) task();
  };
  const id = ThreadId.make("running-thread");
  const threads = Atom.make<ReadonlyArray<{ id: ThreadId; status: "running" | "idle" }>>([
    { id, status: "running" },
  ]);
  const state = Atom.make<AsyncResult.AsyncResult<ThreadState>>(
    AsyncResult.success<ThreadState>({ ...EMPTY_THREAD_STATE, status: "synchronizing" }),
  );
  const kept = createRunningThreadKeepAliveAtom({ threadsAtom: threads, stateAtom: () => state });
  const release = registry.mount(kept);
  expect(registry.get(kept)).toEqual(new Set([id]));
  registry.set(threads, [{ id, status: "idle" }]);
  flush();
  expect(registry.get(kept)).toEqual(new Set([id]));
  registry.set(state, AsyncResult.success<ThreadState>({ ...EMPTY_THREAD_STATE, status: "live" }));
  flush();
  expect(registry.get(kept)).toEqual(new Set());
  release();
  registry.dispose();
});
