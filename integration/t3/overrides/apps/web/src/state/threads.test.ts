import {
  EMPTY_THREAD_STATE,
  type ThreadState,
} from "@t3tools/client-runtime/single-server/state/threads";
import {
  MessageId,
  RunId,
  ThreadId,
  type OrchestrationV2ThreadShell,
} from "@t3tools/contracts/single-server";
import { makeThreadProjectionFixture } from "../test-fixtures";
import * as Option from "effect/Option";
import { AsyncResult, Atom, AtomRegistry } from "effect/reactivity";
import { describe, expect, it } from "vite-plus/test";
import { createRunningThreadKeepAliveAtom } from "./threads";

type Status = "running" | "starting" | "preparing" | "queued" | "waiting" | "idle";
function shell(id: string, status: Status | null) {
  return { id: ThreadId.make(id), status: status ?? "idle" } satisfies Pick<
    OrchestrationV2ThreadShell,
    "id" | "status"
  >;
}
function detail(id: string, status: Status, overrides: Partial<ThreadState> = {}) {
  const projection = makeThreadProjectionFixture();
  const threadId = ThreadId.make(id);
  return AsyncResult.success<ThreadState>({
    ...EMPTY_THREAD_STATE,
    status: "live",
    data: Option.some({
      ...projection,
      thread: { ...projection.thread, id: threadId },
      runs:
        status === "idle"
          ? []
          : [
              {
                id: RunId.make(`run-${id}`),
                threadId,
                ordinal: 1,
                providerInstanceId: projection.thread.providerInstanceId,
                modelSelection: projection.thread.modelSelection,
                providerThreadId: null,
                userMessageId: MessageId.make(`message-${id}`),
                rootNodeId: null,
                activeAttemptId: null,
                status,
                requestedAt: projection.updatedAt,
                startedAt: null,
                completedAt: null,
                checkpointId: null,
                contextHandoffId: null,
              },
            ],
    }),
    ...overrides,
  });
}
function makeHarness() {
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
  const threads = Atom.make<ReadonlyArray<ReturnType<typeof shell>>>([]).pipe(Atom.keepAlive);
  const keys = new Set<ThreadId>();
  const states = Atom.family((_id: ThreadId) =>
    Atom.make<AsyncResult.AsyncResult<ThreadState>>(AsyncResult.success(EMPTY_THREAD_STATE)),
  );
  const stateAtom = (id: string) => {
    const key = ThreadId.make(id);
    keys.add(key);
    return states(key);
  };
  const keepAlive = createRunningThreadKeepAliveAtom({ threadsAtom: threads, stateAtom });
  const unmount = registry.mount(keepAlive);
  return {
    registry,
    threads,
    stateAtom,
    keepAlive,
    [Symbol.dispose]() {
      unmount();
      registry.dispose();
    },
    openStreams: () => {
      flush();
      return [...keys].filter((key) => registry.getNodes().has(states(key))).toSorted();
    },
  };
}

describe("createRunningThreadKeepAliveAtom", () => {
  it("keeps running threads open across shell updates and thread view visits", () => {
    using h = makeHarness();
    h.registry.set(h.threads, [
      shell("a", "running"),
      shell("b", "idle"),
      shell("c", null),
      shell("d", "starting"),
    ]);
    expect(h.openStreams()).toEqual(["a", "d"]);
    const live = detail("a", "running");
    h.registry.set(h.stateAtom("a"), live);
    h.registry.mount(h.stateAtom("a"))();
    const kept = h.registry.get(h.keepAlive);
    h.registry.set(h.threads, [shell("a", "running"), shell("b", "idle"), shell("d", "starting")]);
    expect(h.registry.get(h.keepAlive)).toBe(kept);
    expect(h.openStreams()).toEqual(["a", "d"]);
    expect(h.registry.get(h.stateAtom("a"))).toBe(live);
  });
  it("holds a stopped thread until its own stream is live and shows the stop", () => {
    using h = makeHarness();
    h.registry.set(h.threads, [
      shell("a", "running"),
      shell("b", "running"),
      shell("c", "running"),
    ]);
    h.registry.set(h.stateAtom("a"), detail("a", "running"));
    h.registry.set(
      h.stateAtom("c"),
      detail("c", "running", { status: "cached", error: Option.some("Could not sync.") }),
    );
    h.registry.set(h.threads, [shell("a", "idle"), shell("b", "idle"), shell("c", "idle")]);
    expect(h.openStreams()).toEqual(["a", "b"]);
    h.registry.set(h.stateAtom("a"), detail("a", "idle"));
    h.registry.set(h.stateAtom("b"), detail("b", "idle", { status: "synchronizing" }));
    expect(h.openStreams()).toEqual(["b"]);
    h.registry.set(h.stateAtom("b"), detail("b", "idle"));
    expect(h.openStreams()).toEqual([]);
  });
  it("does not infer deletion from a partial shell, but releases an explicitly deleted detail", () => {
    using h = makeHarness();
    h.registry.set(h.threads, [shell("d", "running")]);
    expect(h.openStreams()).toEqual(["d"]);
    h.registry.set(h.stateAtom("d"), detail("d", "running"));
    h.registry.set(h.threads, []);
    expect(h.openStreams()).toEqual(["d"]);
    h.registry.set(h.stateAtom("d"), detail("d", "idle", { status: "deleted" }));
    expect(h.openStreams()).toEqual([]);
  });
});
