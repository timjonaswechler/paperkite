import { ServerCacheStore } from "@t3tools/client-runtime/single-server/platform/persistence";
import { ThreadId } from "@t3tools/contracts";
import { describe, expect, it } from "@effect/vitest";
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";
import { afterEach, vi } from "vite-plus/test";

import * as ConnectionStorage from "./storage";

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const emptyShell = {
  schemaVersion: 1,
  snapshotSequence: 11,
  projects: [],
  threads: [],
  archivedThreads: [],
};

function database(options: { abortWrite?: boolean; closing?: boolean } = {}) {
  return Object.assign(new EventTarget(), {
    close: vi.fn(),
    transaction: () => {
      if (options.closing)
        throw new DOMException("The database connection is closing.", "InvalidStateError");
      const tx = Object.assign(new EventTarget(), {
        error: options.abortWrite ? new DOMException("Quota exceeded", "QuotaExceededError") : null,
        objectStore: () => ({
          get: () => {
            const request = Object.assign(new EventTarget(), { result: undefined, error: null });
            queueMicrotask(() => {
              request.dispatchEvent(new Event("success"));
              tx.dispatchEvent(new Event("complete"));
            });
            return request;
          },
          put: () =>
            queueMicrotask(() =>
              tx.dispatchEvent(new Event(options.abortWrite ? "abort" : "complete")),
            ),
        }),
      });
      return tx;
    },
  });
}

function install(databases: ReadonlyArray<ReturnType<typeof database>>) {
  let next = 0;
  const open = vi.fn(() => {
    const request = Object.assign(new EventTarget(), { result: databases[next++], error: null });
    queueMicrotask(() => request.dispatchEvent(new Event("success")));
    return request;
  });
  vi.stubGlobal("indexedDB", { open });
  return open;
}

describe("current-server IndexedDB cache", () => {
  it.effect("does not hide database read failures or open any previous catalog", () =>
    Effect.gen(function* () {
      const open = vi.fn(() => {
        const request = Object.assign(new EventTarget(), {
          error: new DOMException("Permission denied", "SecurityError"),
        });
        queueMicrotask(() => request.dispatchEvent(new Event("error")));
        return request;
      });
      vi.stubGlobal("indexedDB", { open });
      yield* Effect.gen(function* () {
        const cache = yield* ServerCacheStore;
        expect(
          (yield* cache.loadThread(ThreadId.make("thread")).pipe(Effect.flip)).message,
        ).toContain("SecurityError");
      }).pipe(Effect.provide(ConnectionStorage.layer));
      expect(open.mock.calls).toEqual([["paperkite:single-server-v2:cache:v1", 1]]);
    }),
  );

  it.effect("fails writes whose transaction commit aborts", () =>
    Effect.gen(function* () {
      const current = database({ abortWrite: true });
      install([current]);
      yield* Effect.gen(function* () {
        const cache = yield* ServerCacheStore;
        expect((yield* cache.saveShell(emptyShell).pipe(Effect.flip)).message).toContain(
          "QuotaExceededError",
        );
      }).pipe(Effect.provide(ConnectionStorage.layer));
      expect(current.close).toHaveBeenCalledOnce();
    }),
  );

  it.effect(
    "shares one reopen after a forced close and finalizes only the current connection",
    () =>
      Effect.gen(function* () {
        const first = database();
        const second = database();
        const open = install([first, second]);
        yield* Effect.gen(function* () {
          const cache = yield* ServerCacheStore;
          const thread = ThreadId.make("thread");
          expect(yield* cache.loadThread(thread)).toEqual(Option.none());
          expect(open).toHaveBeenCalledTimes(1);
          first.dispatchEvent(new Event("close"));
          expect(
            yield* Effect.all([cache.loadThread(thread), cache.loadThread(thread)], {
              concurrency: 2,
            }),
          ).toEqual([Option.none(), Option.none()]);
          expect(open).toHaveBeenCalledTimes(2);
        }).pipe(Effect.provide(ConnectionStorage.layer));
        expect(first.close).not.toHaveBeenCalled();
        expect(second.close).toHaveBeenCalledOnce();
      }),
  );

  it.effect("reopens and retries once when the connection closed without a close event", () =>
    Effect.gen(function* () {
      const closing = database({ closing: true });
      const fresh = database();
      const open = install([closing, fresh]);
      yield* Effect.gen(function* () {
        const cache = yield* ServerCacheStore;
        expect(yield* cache.loadThread(ThreadId.make("thread"))).toEqual(Option.none());
        expect(open).toHaveBeenCalledTimes(2);
      }).pipe(Effect.provide(ConnectionStorage.layer));
      expect(fresh.close).toHaveBeenCalledOnce();
    }),
  );

  it.effect("surfaces a repeated invalid-state failure instead of retrying indefinitely", () =>
    Effect.gen(function* () {
      const open = install([database({ closing: true }), database({ closing: true })]);
      yield* Effect.gen(function* () {
        const cache = yield* ServerCacheStore;
        expect(
          (yield* cache.loadThread(ThreadId.make("thread")).pipe(Effect.flip)).message,
        ).toContain("InvalidStateError");
        expect(open).toHaveBeenCalledTimes(2);
      }).pipe(Effect.provide(ConnectionStorage.layer));
    }),
  );
});
