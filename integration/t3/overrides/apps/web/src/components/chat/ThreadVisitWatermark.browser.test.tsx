import {
  claimThreadOpen,
  localThreadOpenedAt,
} from "@t3tools/client-runtime/single-server/state/thread-search";
import { threadRef } from "@t3tools/client-runtime/single-server/references";
import type { ThreadShell } from "@t3tools/client-runtime/single-server/state/models";
import type { RpcInput, RpcSuccess } from "@t3tools/client-runtime/single-server/rpc";
import {
  ORCHESTRATION_V2_WS_METHODS,
  ThreadId,
  type ThreadRef,
} from "@t3tools/contracts/single-server";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as Queue from "effect/Queue";
import * as Stream from "effect/Stream";
import { useLayoutEffect } from "react";
import { expect, it, vi } from "vite-plus/test";

import { answerRpc, installFakeServer, shellOf, threadWithHistory } from "../../../test/fakeServer";
import { act, fakeTimers, render } from "../../../test/render";
import { AppAtomRegistryProvider } from "../../rpc/atomRegistry";
import { useThreadShell } from "../../state/entities";
import { useServerConfig } from "../../state/server";
import { useServerAccessState } from "../../state/session";

vi.mock(import("~/lib/runtime"), async (original) => {
  const actual = await original();
  const Layer = await import("effect/Layer");
  const { FetchHttpClient } = await import("effect/http");
  return {
    ...actual,
    layer: Layer.merge(
      actual.layer,
      Layer.succeed(FetchHttpClient.Fetch, (input, init) => globalThis.fetch(input, init)),
    ),
  };
});
vi.mock(import("@t3tools/client-runtime/single-server/session"), async (original) => {
  const [actual, { fakeSessionFactory }, Layer] = await Promise.all([
    original(),
    import("../../../test/fakeServer"),
    import("effect/Layer"),
  ]);
  return {
    ...actual,
    sessionLayer: () => Layer.succeed(actual.RpcSessionFactory, fakeSessionFactory),
  };
});

import { ThreadVisitWatermark } from "./ThreadVisitWatermark";

const NOW = Date.parse("2026-01-04T00:00:00.000Z");
const threadA = threadRef(ThreadId.make("a"));
const threadB = threadRef(ThreadId.make("b"));
const threadC = threadRef(ThreadId.make("c"));
const completedAt = "2026-01-03T00:00:00.000Z";
const dispatchTag = ORCHESTRATION_V2_WS_METHODS.dispatchCommand;
type Visit = Extract<RpcInput<typeof dispatchTag>, { type: "thread.visit" }>;
interface Scenario {
  readonly ref: ThreadRef;
  readonly updatedAt: string;
}

function ConnectionProbe() {
  const access = useServerAccessState();
  const config = useServerConfig();
  return (
    <output aria-label="Visit transport">
      {access.data.connected && config !== null ? "ready" : "pending"}
    </output>
  );
}

function ShellProbe({
  target,
  onRead,
}: {
  target: ThreadRef;
  onRead: (shell: ThreadShell) => void;
}) {
  const shell = useThreadShell(target);
  useLayoutEffect(() => {
    if (shell !== null) onRead(shell);
  }, [shell, onRead]);
  return (
    <output aria-label={`Visit shell ${target.threadId}`}>{shell?.updatedAt ?? "pending"}</output>
  );
}

async function setup(scenarios: readonly Scenario[]) {
  await using stack = new AsyncDisposableStack();
  const transport = stack.use(
    installFakeServer(
      scenarios.map(({ ref }) => ({
        id: ref.threadId,
        title: `Thread ${ref.threadId}`,
        runs: [],
        items: [],
      })),
    ),
  );
  const original = transport.handlers[ORCHESTRATION_V2_WS_METHODS.subscribeShell];
  if (original === undefined) throw new Error("Missing genuine fixture shell producer.");
  const dates = new Map(
    scenarios.map(({ ref, updatedAt }) => [ref.threadId, DateTime.makeUnsafe(updatedAt)]),
  );
  stack.use(
    answerRpc(ORCHESTRATION_V2_WS_METHODS.subscribeShell, (input) =>
      original(input).pipe(
        Stream.map((item) =>
          item.kind !== "snapshot"
            ? item
            : {
                ...item,
                snapshot: {
                  ...item.snapshot,
                  threads: item.snapshot.threads.map((shell) => ({
                    ...shell,
                    updatedAt: dates.get(shell.id) ?? shell.updatedAt,
                    lastVisitedAt: DateTime.makeUnsafe("2026-01-01T00:00:00.000Z"),
                  })),
                },
              },
        ),
      ),
    ),
  );
  const visits: Visit[] = [];
  const arrivals = Array.from({ length: 3 }, () => Promise.withResolvers<void>());
  let streamSequence = transport.sequence;
  stack.use(
    answerRpc(dispatchTag, (command) =>
      Effect.sync(() => {
        if (command.type !== "thread.visit")
          throw new Error("Unexpected synthetic watermark command.");
        visits.push(command);
        arrivals[visits.length - 1]?.resolve();
        const receipt: RpcSuccess<typeof dispatchTag> = { sequence: streamSequence };
        return receipt;
      }),
    ),
  );
  const observed = new Map<ThreadId, ThreadShell>();
  const completionObserved = Promise.withResolvers<void>();
  const onRead = (shell: ThreadShell) => {
    observed.set(shell.id, shell);
    if (
      shell.id === threadC.threadId &&
      shell.latestRun?.completedAt === completedAt &&
      shell.updatedAt === completedAt
    ) {
      completionObserved.resolve();
    }
  };
  const tree = (tracked: ThreadRef | null) => (
    <AppAtomRegistryProvider>
      <ConnectionProbe />
      {scenarios.map(({ ref }) => (
        <ShellProbe key={ref.threadId} target={ref} onRead={onRead} />
      ))}
      {tracked === null ? null : <ThreadVisitWatermark threadRef={tracked} />}
    </AppAtomRegistryProvider>
  );
  const screen = stack.use(await render(tree(null)));
  // Real transport/config/shell acquisition happens before the approved fake clock.
  await expect
    .element(screen.getByRole("status", { name: "Visit transport" }))
    .toHaveTextContent("ready");
  for (const scenario of scenarios) {
    await expect
      .element(screen.getByRole("status", { name: `Visit shell ${scenario.ref.threadId}` }))
      .toHaveTextContent(scenario.updatedAt);
  }
  const ownership = stack.move();
  return {
    visits,
    observed,
    completionObserved: completionObserved.promise,
    arrival(index: number) {
      const milestone = arrivals[index];
      if (milestone === undefined) throw new Error("Unexpected visit arrival index.");
      return milestone.promise;
    },
    visitedThreadIds: () => visits.map((visit) => visit.threadId),
    track: (ref: ThreadRef) => screen.rerender(tree(ref)),
    complete: () =>
      act(() => {
        const shell = {
          ...shellOf(threadWithHistory(threadC.threadId, 1)),
          updatedAt: DateTime.makeUnsafe(completedAt),
          lastVisitedAt: DateTime.makeUnsafe("2026-01-02T00:00:00.000Z"),
          latestRunCompletedAt: DateTime.makeUnsafe(completedAt),
        };
        expect(transport.shellSubscribers.size).toBeGreaterThan(0);
        streamSequence += 1;
        for (const queue of transport.shellSubscribers) {
          expect(
            Queue.offerUnsafe(queue, {
              kind: "thread.updated",
              sequence: streamSequence,
              location: "active",
              thread: shell,
            }),
          ).toBe(true);
        }
      }),
    unmount: screen.unmount,
    [Symbol.asyncDispose]: () => ownership.disposeAsync(),
  };
}

// Synthetic client watermark intent, not backend visit storage or real OS focus.
it("records the visit of the next thread at once after switching threads", async () => {
  await using fixture = await setup([
    { ref: threadA, updatedAt: "2026-01-02T00:00:00.000Z" },
    { ref: threadB, updatedAt: "2026-01-03T00:00:00.000Z" },
  ]);
  using _focus = vi.spyOn(document, "hasFocus").mockReturnValue(true);
  using _timers = fakeTimers();
  vi.setSystemTime(NOW);
  await using _tracker = { [Symbol.asyncDispose]: fixture.unmount };
  await fixture.track(threadA);
  await fixture.arrival(0);
  expect(vi.getMockedSystemTime()?.toISOString()).toBe("2026-01-04T00:00:00.000Z");
  expect(fixture.visitedThreadIds()).toEqual(["a"]);

  // A palette pick already sent B's open with its query, so B's visit is a plain watermark advance.
  claimThreadOpen(threadB.threadId, NOW);

  await fixture.track(threadB);
  await fixture.arrival(1);
  expect(vi.getMockedSystemTime()?.toISOString()).toBe("2026-01-04T00:00:00.000Z");

  // Thread A's throttle must not hold back B's first watermark: leaving B
  // within the throttle window would otherwise keep it unread.
  expect(fixture.visitedThreadIds()).toEqual(["a", "b"]);
  expect(fixture.visits.map((visit) => visit.visitedAt)).toEqual([
    "2026-01-02T00:00:00.000Z",
    "2026-01-03T00:00:00.000Z",
  ]);
  expect(fixture.visits[1]?.opened).toBeUndefined();
});

it("does not mark a run that finishes in a background window as seen", async () => {
  await using fixture = await setup([{ ref: threadC, updatedAt: "2026-01-02T00:00:00.000Z" }]);
  let focused = true;
  let visibility: DocumentVisibilityState = "visible";
  using _focus = vi.spyOn(document, "hasFocus").mockImplementation(() => focused);
  using _visibility = vi
    .spyOn(document, "visibilityState", "get")
    .mockImplementation(() => visibility);
  using _timers = fakeTimers();
  vi.setSystemTime(NOW);
  await using _tracker = { [Symbol.asyncDispose]: fixture.unmount };

  await fixture.track(threadC);
  await fixture.arrival(0);
  expect(fixture.visitedThreadIds()).toEqual(["c"]);

  // The user switches to another app while the run is still working.
  focused = false;
  visibility = "hidden";
  await act(() => {
    window.dispatchEvent(new Event("blur"));
    document.dispatchEvent(new Event("visibilitychange"));
  });
  await fixture.complete();
  await fixture.completionObserved;
  expect(fixture.observed.get(threadC.threadId)?.latestRun?.completedAt).toBe(completedAt);
  await act(() => vi.advanceTimersByTime(60_000));

  expect(fixture.visitedThreadIds()).toEqual(["c"]);

  focused = true;
  visibility = "visible";
  await act(() => {
    document.dispatchEvent(new Event("visibilitychange"));
    window.dispatchEvent(new Event("focus"));
  });
  await fixture.arrival(1);

  expect(fixture.visitedThreadIds()).toEqual(["c", "c"]);
});

it("reports A, B and the return to A within a single scoring window", async () => {
  await using fixture = await setup([
    { ref: threadA, updatedAt: "2026-01-02T00:00:00.000Z" },
    { ref: threadB, updatedAt: "2026-01-03T00:00:00.000Z" },
  ]);
  using _focus = vi.spyOn(document, "hasFocus").mockReturnValue(true);
  using _timers = fakeTimers();
  await using _tracker = { [Symbol.asyncDispose]: fixture.unmount };
  vi.setSystemTime(NOW);
  for (const [index, ref] of [threadA, threadB, threadA].entries()) {
    const time = NOW + (index + 1) * 1000;
    vi.setSystemTime(time);
    await fixture.track(ref);
    expect(localThreadOpenedAt(ref.threadId)).toBe(time);
    await fixture.arrival(index);
  }
  expect(fixture.visitedThreadIds()).toEqual(["a", "b", "a"]);
  expect(fixture.visits.map((visit) => visit.opened)).toEqual([true, true, true]);
});
