import { threadRef } from "@t3tools/client-runtime/single-server/references";
import { EMPTY_THREAD_STATE } from "@t3tools/client-runtime/single-server/state/threads";
import { ThreadId } from "@t3tools/contracts";
import {
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
} from "@tanstack/react-router";
import * as DateTime from "effect/DateTime";
import * as Option from "effect/Option";
import { describe, expect, it } from "vite-plus/test";

import { makeThreadProjectionFixture } from "./test-fixtures";

import {
  buildThreadRouteParams,
  isThreadRoutePathname,
  isThreadRouteSnapshotAuthoritative,
  resolveActiveThreadRouteRef,
  resolveThreadRouteRef,
  resolveThreadRouteRenderState,
  resolveThreadRouteTarget,
} from "./threadRoutes";

describe("threadRoutes", () => {
  it("matches only the thread's canonical pathname without decoding twice", () => {
    const ref = threadRef(ThreadId.make("thread-1"));
    expect(isThreadRoutePathname("/threads/thread-1", ref)).toBe(true);
    expect(isThreadRoutePathname("/threads/thread-1/", ref)).toBe(true);
    for (const path of [
      "/new",
      "/threads/thread-2",
      "/env-1/thread-1",
      "/env-2/thread-1",
      "/draft/thread-1",
      "/threads/thread-1/extra",
    ]) {
      expect(isThreadRoutePathname(path, ref)).toBe(false);
    }
    const encodedRef = threadRef(ThreadId.make("mcp:example/part"));
    expect(isThreadRoutePathname("/threads/mcp%3Aexample%2Fpart", encodedRef)).toBe(true);
    expect(isThreadRoutePathname("/threads/mcp%3Aexample%2Fpart/", encodedRef)).toBe(true);
    for (const path of [
      "/threads/mcp%3Aexample/part",
      "/threads/mcp%253Aexample%2Fpart",
      "/threads/mcp%ZZexample",
      "/threads/mcp%3Aexample%2Fpart/extra",
    ]) {
      expect(isThreadRoutePathname(path, encodedRef)).toBe(false);
    }
    expect(
      isThreadRoutePathname("/threads/mcp%253Aexample", threadRef(ThreadId.make("mcp%3Aexample"))),
    ).toBe(true);
  });

  it.each(["mcp:example/part #?%", "mcp%3Aexample"])(
    "navigates to a canonical thread URL and preserves the ID %s",
    async (threadId) => {
      const root = createRootRoute();
      const thread = createRoute({ getParentRoute: () => root, path: "threads/$threadId" });
      const draft = createRoute({ getParentRoute: () => root, path: "draft/$draftId" });
      const router = createRouter({
        routeTree: root.addChildren([thread, draft]),
        history: createMemoryHistory({ initialEntries: ["/draft/new"] }),
      });
      await router.load();
      const ref = threadRef(ThreadId.make(threadId));
      await router.navigate({
        to: "/threads/$threadId",
        params: buildThreadRouteParams(ref),
      });
      expect(new URL(router.state.location.href, "https://paperkite.test").pathname).toBe(
        `/threads/${encodeURIComponent(threadId)}`,
      );
      expect(router.state.matches.at(-1)?.params).toEqual({ threadId });
      expect(isThreadRoutePathname(router.state.location.pathname, ref)).toBe(true);
      expect(resolveThreadRouteTarget(router.state.matches.at(-1)?.params ?? {})).toEqual({
        kind: "server",
        threadRef: ref,
      });
      await router.navigate({ to: "/draft/$draftId", params: { draftId: "draft/with #?%" } });
      expect(new URL(router.state.location.href, "https://paperkite.test").pathname).toBe(
        "/draft/draft%2Fwith%20%23%3F%25",
      );
      expect(isThreadRoutePathname(router.state.location.pathname, ref)).toBe(false);
    },
  );

  it("resolves a raw thread ID without server metadata and rejects every qualified legacy route", () => {
    const threadId = ThreadId.make("same-thread");
    expect(resolveThreadRouteRef({ threadId })).toEqual({ threadId });
    expect(resolveThreadRouteTarget({ threadId })).toEqual({
      kind: "server",
      threadRef: { threadId },
    });
    for (const environmentId of ["local", "foreign", ""]) {
      expect(resolveThreadRouteRef({ environmentId, threadId })).toBeNull();
      expect(resolveThreadRouteTarget({ environmentId, threadId, draftId: "draft-1" })).toBeNull();
    }
    expect(resolveThreadRouteTarget({ draftId: "draft-1" })).toEqual({
      kind: "draft",
      draftId: "draft-1",
    });
    expect(resolveThreadRouteTarget({})).toBeNull();
  });

  it("resolves the backing thread while a draft route is being promoted", () => {
    const target = resolveThreadRouteTarget({ draftId: "draft-1" });

    expect(
      resolveActiveThreadRouteRef(target, {
        threadId: ThreadId.make("draft-thread"),
        promotedTo: threadRef(ThreadId.make("server-thread")),
      }),
    ).toEqual({
      threadId: "server-thread",
    });
    expect(
      resolveActiveThreadRouteRef(target, null, threadRef(ThreadId.make("server-thread"))),
    ).toEqual({ threadId: "server-thread" });
  });

  it("does not treat a draft's reserved thread ref as an active sidebar thread", () => {
    const target = resolveThreadRouteTarget({ draftId: "draft-1" });

    expect(
      resolveActiveThreadRouteRef(target, {
        threadId: ThreadId.make("draft-thread"),
        promotedTo: null,
      }),
    ).toBeNull();
  });

  it.each([
    { status: "cached", source: "server thread" },
    { status: "cached", source: "draft" },
  ] as const)(
    "keeps available $source visible while the shell is $status",
    ({ status, source }) => {
      expect(
        resolveThreadRouteRenderState({
          bootstrapComplete: isThreadRouteSnapshotAuthoritative(status),
          serverThreadExists: source === "server thread",
          serverThreadDeleted: false,
          unlistedThreadDetail: EMPTY_THREAD_STATE,
          draftThreadExists: source === "draft",
        }),
      ).toBe("ready");
    },
  );

  it("distinguishes bootstrap loading from a missing thread", () => {
    expect(
      resolveThreadRouteRenderState({
        bootstrapComplete: false,
        serverThreadExists: false,
        serverThreadDeleted: false,
        unlistedThreadDetail: { ...EMPTY_THREAD_STATE, status: "deleted" },
        draftThreadExists: false,
      }),
    ).toBe("loading");
    expect(
      resolveThreadRouteRenderState({
        bootstrapComplete: true,
        serverThreadExists: false,
        serverThreadDeleted: false,
        unlistedThreadDetail: { ...EMPTY_THREAD_STATE, status: "deleted" },
        draftThreadExists: false,
      }),
    ).toBe("missing");
    // A failed server connection cannot confirm that a chat is missing.
    expect(
      resolveThreadRouteRenderState({
        bootstrapComplete: false,
        serverThreadExists: false,
        serverThreadDeleted: false,
        unlistedThreadDetail: EMPTY_THREAD_STATE,
        draftThreadExists: false,
        serverUnreachable: true,
      }),
    ).toBe("unreachable");
  });

  it("opens an unlisted server thread once its detail arrives, without waiting for the shell", () => {
    const route = {
      bootstrapComplete: isThreadRouteSnapshotAuthoritative("live"),
      serverThreadExists: false,
      serverThreadDeleted: false,
      draftThreadExists: false,
    };

    expect(
      resolveThreadRouteRenderState({
        ...route,
        unlistedThreadDetail: EMPTY_THREAD_STATE,
      }),
    ).toBe("loading");
    expect(
      resolveThreadRouteRenderState({
        ...route,
        unlistedThreadDetail: {
          ...EMPTY_THREAD_STATE,
          status: "synchronizing",
        },
      }),
    ).toBe("loading");
    expect(
      resolveThreadRouteRenderState({
        ...route,
        unlistedThreadDetail: {
          ...EMPTY_THREAD_STATE,
          status: "synchronizing",
          error: Option.some("Connection interrupted"),
        },
      }),
    ).toBe("loading");
    expect(
      resolveThreadRouteRenderState({
        ...route,
        unlistedThreadDetail: {
          ...EMPTY_THREAD_STATE,
          status: "live",
          data: Option.some(makeThreadProjectionFixture()),
        },
      }),
    ).toBe("ready");
  });

  it.each(["missing", "deleted", "archived"] as const)(
    "reports an unlisted thread as missing only after detail confirms it is %s",
    (outcome) => {
      const route = {
        bootstrapComplete: isThreadRouteSnapshotAuthoritative("live"),
        serverThreadExists: false,
        serverThreadDeleted: false,
        draftThreadExists: false,
      };
      expect(
        resolveThreadRouteRenderState({
          ...route,
          unlistedThreadDetail: {
            ...EMPTY_THREAD_STATE,
            status: "synchronizing",
          },
        }),
      ).toBe("loading");

      const projection = makeThreadProjectionFixture();
      const removedAt = DateTime.makeUnsafe("2026-01-02T00:00:00Z");
      expect(
        resolveThreadRouteRenderState({
          ...route,
          unlistedThreadDetail:
            outcome === "missing"
              ? { ...EMPTY_THREAD_STATE, status: "deleted" }
              : {
                  ...EMPTY_THREAD_STATE,
                  status: "live",
                  data: Option.some({
                    ...projection,
                    thread: {
                      ...projection.thread,
                      deletedAt: outcome === "deleted" ? removedAt : null,
                      archivedAt: outcome === "archived" ? removedAt : null,
                    },
                  }),
                },
        }),
      ).toBe("missing");
    },
  );

  it("waits for the live shell before reporting a deleted thread as missing", () => {
    expect(
      resolveThreadRouteRenderState({
        bootstrapComplete: isThreadRouteSnapshotAuthoritative("cached"),
        serverThreadExists: true,
        serverThreadDeleted: true,
        unlistedThreadDetail: EMPTY_THREAD_STATE,
        draftThreadExists: false,
      }),
    ).toBe("loading");
  });
});
