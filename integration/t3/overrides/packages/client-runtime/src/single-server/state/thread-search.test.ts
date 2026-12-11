import {
  ProjectId,
  ThreadId,
  OrchestrationV2ThreadShell as NativeThreadShell,
} from "@t3tools/contracts";
import { OrchestrationV2ThreadShell } from "@t3tools/contracts/single-server";
import * as Cause from "effect/Cause";
import * as Schema from "effect/Schema";
import { AsyncResult, Atom, AtomRegistry } from "effect/reactivity";
import { describe, expect, it } from "vite-plus/test";
import { v2ThreadShell } from "../../state/orchestrationV2TestFixtures.ts";
import {
  claimThreadOpen,
  localThreadOpenedAt,
  createThreadSearchResultsAtomFamily,
  makeThreadSearchKey,
  threadSearchMatchKey,
  threadSearchSubject,
  nextShownOrder,
  visibleThreadSearch,
  type ThreadSearchMatch,
} from "./thread-search.ts";

const decodeOrchestrationV2ThreadShell = Schema.decodeSync(OrchestrationV2ThreadShell);
const encodeNativeThreadShell = Schema.encodeSync(NativeThreadShell);

const match: ThreadSearchMatch = {
  threadId: ThreadId.make("thread-search"),
  projectId: ProjectId.make("project-search"),
  source: "user",
  snippet: "needle",
  messageCreatedAt: null,
};

it("uses exact thread IDs rather than tuple or delimiter namespaces", () => {
  expect(threadSearchMatchKey({ threadId: ThreadId.make("a:b\u0000c") })).toBe("a:b\u0000c");
  expect(threadSearchMatchKey({ threadId: ThreadId.make("a\u0000b:c") })).not.toBe(
    threadSearchMatchKey({ threadId: ThreadId.make("a:b\u0000c") }),
  );
  expect(makeThreadSearchKey("needle")).toBe('["needle"]');
});

it("does not request invalid, obsolete scoped, or too-short message searches", () => {
  let requests = 0;
  const search = createThreadSearchResultsAtomFamily({
    getSearchAtom: () => {
      requests += 1;
      return Atom.make(AsyncResult.success({ matches: [match] }));
    },
    labelPrefix: "test:single-search",
  });
  const registry = AtomRegistry.make();
  try {
    for (const key of [
      "not json{{",
      makeThreadSearchKey("x".repeat(201)),
      '[["old-environment"],"needle"]',
      makeThreadSearchKey("ui"),
      makeThreadSearchKey("needle", { titlesOnly: true }),
    ]) {
      expect(registry.get(search.results(key))).toEqual({
        matches: [],
        isLoading: false,
        failed: false,
        rows: [],
      });
    }
    expect(requests).toBe(0);
  } finally {
    registry.dispose();
  }
});

it("distinguishes pending, failed and answered-empty results without wrapping real match identities", () => {
  const answer = { matches: [match] };
  const resultAtom = Atom.make<AsyncResult.AsyncResult<typeof answer, Error>>(
    AsyncResult.initial(true),
  );
  const search = createThreadSearchResultsAtomFamily({
    getSearchAtom: () => resultAtom,
    labelPrefix: "test:single-search",
  });
  const key = makeThreadSearchKey("needle");
  const registry = AtomRegistry.make();
  const unmount = registry.mount(search.results(key));
  try {
    expect(registry.get(search.results(key))).toMatchObject({ isLoading: true, failed: false });
    registry.set(resultAtom, AsyncResult.failure(Cause.fail(new Error("search offline"))));
    expect(registry.get(search.results(key))).toMatchObject({
      isLoading: false,
      failed: true,
      matches: [],
    });
    registry.set(resultAtom, AsyncResult.success(answer));
    expect(registry.get(search.results(key)).matches).toBe(answer.matches);
    expect(registry.get(search.results(key)).matches[0]).not.toHaveProperty("environmentId");
    registry.set(resultAtom, AsyncResult.success({ matches: [] }));
    expect(registry.get(search.results(key))).toMatchObject({
      isLoading: false,
      failed: false,
      matches: [],
    });
  } finally {
    unmount();
    registry.dispose();
  }
});

it("requests and retains real older settled rows with project/title scope only when needed", () => {
  const row = decodeOrchestrationV2ThreadShell(encodeNativeThreadShell(v2ThreadShell));
  const requests: unknown[] = [];
  const before = Atom.make<string | null>("2026-10-01T00:00:00.000Z");
  const search = createThreadSearchResultsAtomFamily({
    getSearchAtom: (input) => {
      requests.push(input);
      return Atom.make(AsyncResult.success({ matches: [], snapshotSequence: 9, threads: [row] }));
    },
    olderSettledBefore: before,
    labelPrefix: "test:single-search",
  });
  const registry = AtomRegistry.make();
  const scope = { projectIds: [ProjectId.make("project-a")] };
  const key = makeThreadSearchKey("ui", scope);
  const unmount = registry.mount(search.rows(key));
  try {
    const rows = registry.get(search.rows(key));
    expect(rows).toEqual([{ snapshotSequence: 9, threads: [row] }]);
    expect(rows[0]?.threads[0]).toBe(row);
    expect(registry.get(search.rows(key))).toBe(rows);
    expect(requests).toEqual([
      {
        query: "ui",
        olderSettledBefore: "2026-10-01T00:00:00.000Z",
        projectIds: scope.projectIds,
        titlesOnly: true,
      },
    ]);
    registry.set(before, null);
    expect(registry.get(search.rows(key))).toEqual([]);
    expect(requests).toHaveLength(1);
    registry.get(search.results(makeThreadSearchKey("needle", scope)));
    // Scope is for omitted older rows; the ordinary message endpoint still searches the loaded shell.
    expect(requests[1]).toEqual({ query: "needle" });
  } finally {
    unmount();
    registry.dispose();
  }
});

it("keeps refined or widened pending searches visible and clears unrelated results", () => {
  const previous = { query: "websock", matches: [match] };
  expect(visibleThreadSearch("WEBSOCKE", null, previous)).toBe(previous);
  expect(visibleThreadSearch("webso", null, previous)).toBe(previous);
  expect(visibleThreadSearch("billing", null, previous)).toEqual({ query: "", matches: [] });
  const ready = { query: "websocke", matches: [] };
  expect(visibleThreadSearch("websocke", ready, previous)).toBe(ready);
});

it("preserves open deduplication while invalidating cached subjects on every local open", () => {
  const id = ThreadId.make("product-local-open");
  const thread = {
    id,
    title: "Local",
    createdAt: "2026-10-01T00:00:00.000Z",
    updatedAt: "2026-10-20T00:00:00.000Z",
    latestUserMessageAt: "2026-10-20T00:00:00.000Z",
    opens: null,
  };
  const initial = threadSearchSubject(thread, "Project");
  expect(threadSearchSubject(thread, "Project")).toBe(initial);
  expect(claimThreadOpen(id, 1_000)).toBe(true);
  expect(claimThreadOpen(id, 2_000)).toBe(false);
  expect(localThreadOpenedAt(id)).toBe(2_000);
  const opened = threadSearchSubject(thread, "Project");
  expect(opened).not.toBe(initial);
  expect(opened.opens).toEqual({ openedAt: 2_000, score: 1, picks: [] });
  expect(opened).not.toHaveProperty("environmentLabel");
  expect(opened).not.toHaveProperty("branch");
  expect(opened).not.toHaveProperty("pullRequests");
  expect(threadSearchSubject(thread, "Other").projectTitle).toBe("Other");
  expect(claimThreadOpen(id, 601_000)).toBe(true);
});

it("counts activity from user-authored messages, with older-server fallback rather than agent wakeups", () => {
  const thread = {
    id: ThreadId.make("product-agent-wakeup"),
    title: "Agent",
    createdAt: "2026-10-01T00:00:00.000Z",
    updatedAt: "2026-10-20T00:00:00.000Z",
    latestUserMessageAt: "2026-10-20T00:00:00.000Z",
    opens: null,
  };
  expect(
    threadSearchSubject({ ...thread, latestUserAuthoredMessageAt: null }, null).activityAt,
  ).toBe(Date.parse(thread.createdAt));
  expect(
    threadSearchSubject(
      { ...thread, latestUserAuthoredMessageAt: "2026-10-05T00:00:00.000Z" },
      null,
    ).activityAt,
  ).toBe(Date.parse("2026-10-05T00:00:00.000Z"));
  expect(threadSearchSubject(thread, null).activityAt).toBe(Date.parse(thread.latestUserMessageAt));
});

describe("shown search order", () => {
  it("holds visible rows while late higher-ranked matches take only the spare window", () => {
    const firstRanked = Array.from({ length: 12 }, (_, index) => `a${index}`);
    const first = nextShownOrder(null, "rust", firstRanked, 10);
    const late = ["b0", "b1", "b2", "b3"];
    const second = nextShownOrder(first, "rust", [...late, ...firstRanked], 10);
    expect(second.keys.slice(0, second.shown)).toEqual([
      ...firstRanked.slice(0, 10),
      "b0",
      "b1",
      "b2",
    ]);
    expect(nextShownOrder(second, "rust", [...late, ...firstRanked], 10)).toBe(second);
    const third = nextShownOrder(second, "rust", ["c0", ...late, ...firstRanked], 10);
    expect(third.shown).toBe(13);
    expect(third.keys.slice(0, third.shown)).toEqual(second.keys.slice(0, second.shown));
    expect(nextShownOrder(second, "rusty", ["b0"], 10).keys).toEqual(["b0"]);
    expect(nextShownOrder(second, "rust", ["a2", "b0"], 10).keys).toEqual(["a2", "b0"]);
  });
});
