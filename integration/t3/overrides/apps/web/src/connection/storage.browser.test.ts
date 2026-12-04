import { ServerCacheStore } from "@t3tools/client-runtime/single-server/platform/persistence";
import { ThreadId, TurnItemId, MessageId } from "@t3tools/contracts";
import type { OrchestrationV2ThreadDetailSnapshot } from "@t3tools/contracts/single-server";
import { describe, expect, it } from "@effect/vitest";
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as Fiber from "effect/Fiber";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import { TestClock } from "effect/testing";
import { commands } from "vite-plus/test/browser";

import { makeThreadProjectionFixture } from "../test-fixtures";
import * as ConnectionStorage from "./storage";

const openTab = Layer.build(Layer.fresh(ConnectionStorage.layer)).pipe(
  Effect.map((context) => Context.get(context, ServerCacheStore)),
);
const network = Effect.acquireRelease(
  Effect.promise(() => commands.startW02NetworkFixture()),
  () => Effect.promise(() => commands.stopW02NetworkFixture()),
);
function snapshot(id: string, sequence = 1): OrchestrationV2ThreadDetailSnapshot {
  const projection = makeThreadProjectionFixture();
  return {
    snapshotSequence: sequence,
    projection: { ...projection, thread: { ...projection.thread, id: ThreadId.make(id) } },
  };
}

describe("current-origin IndexedDB cache", () => {
  it.effect("round trips raw thread ownership and removes only the named thread", () =>
    Effect.gen(function* () {
      yield* network;
      const cache = yield* openTab;
      const first = snapshot("cache-first");
      const second = snapshot("cache-second", 23);
      yield* cache.saveThread(first);
      yield* cache.saveThread(second);
      const reopened = yield* openTab;
      expect(yield* reopened.loadThread(ThreadId.make("cache-first"))).toEqual(Option.some(first));
      expect(yield* reopened.loadThread(ThreadId.make("cache-second"))).toEqual(
        Option.some(second),
      );
      expect(yield* reopened.loadThread(ThreadId.make("cache-missing"))).toEqual(Option.none());
      yield* cache.removeThread(ThreadId.make("cache-first"));
      expect(yield* reopened.loadThread(ThreadId.make("cache-first"))).toEqual(Option.none());
      expect(yield* reopened.loadThread(ThreadId.make("cache-second"))).toEqual(
        Option.some(second),
      );
      const database = yield* Effect.acquireRelease(
        Effect.callback<IDBDatabase>((resume) => {
          const request = indexedDB.open(ConnectionStorage.DATABASE_NAME);
          request.addEventListener("success", () => resume(Effect.succeed(request.result)));
        }),
        (opened) => Effect.sync(() => opened.close()),
      );
      // Seed only this fresh database: valid bytes under the wrong owner and malformed bytes.
      yield* Effect.callback<void>((resume) => {
        const transaction = database.transaction("threads", "readwrite");
        const rows = transaction.objectStore("threads");
        const request = rows.get("cache-second");
        request.addEventListener("success", () => {
          rows.put(request.result, "cache-wrong-owner");
          rows.put("{not-json", "cache-corrupt");
        });
        transaction.addEventListener("complete", () => resume(Effect.void));
      });
      expect(yield* reopened.loadThread(ThreadId.make("cache-wrong-owner"))).toEqual(Option.none());
      expect(yield* reopened.loadThread(ThreadId.make("cache-corrupt"))).toEqual(Option.none());
    }),
  );

  it.effect("keeps independent raw thread rows across two tabs' bursts of saves", () =>
    Effect.gen(function* () {
      yield* network;
      const tabs = [yield* openTab, yield* openTab];
      const snapshots = Array.from({ length: 32 }, (_, index) =>
        snapshot(`burst-${index}`, index + 10),
      );
      yield* Effect.forEach(snapshots, (value, index) => tabs[index % 2]!.saveThread(value), {
        concurrency: 2,
      });
      for (const value of snapshots)
        expect(yield* tabs[1]!.loadThread(value.projection.thread.id)).toEqual(Option.some(value));
      const replacement = snapshot("burst-0", 99);
      yield* tabs[0]!.saveThread(replacement);
      expect(yield* tabs[1]!.loadThread(ThreadId.make("burst-0"))).toEqual(
        Option.some(replacement),
      );
      expect(yield* tabs[0]!.loadThread(ThreadId.make("burst-31"))).toEqual(
        Option.some(snapshots[31]),
      );
    }),
  );

  it.effect("drops an older thread copy when its replacement exceeds the 4 MiB limit", () =>
    Effect.gen(function* () {
      yield* network;
      const cache = yield* openTab;
      const small = snapshot("cache-oversize");
      yield* cache.saveThread(small);
      const oversized: OrchestrationV2ThreadDetailSnapshot = {
        ...small,
        snapshotSequence: 2,
        projection: {
          ...small.projection,
          turnItems: [
            {
              id: TurnItemId.make("oversize-reply"),
              threadId: small.projection.thread.id,
              runId: null,
              nodeId: null,
              providerThreadId: null,
              providerTurnId: null,
              nativeItemRef: null,
              parentItemId: null,
              ordinal: 1,
              status: "completed",
              title: null,
              startedAt: small.projection.thread.createdAt,
              completedAt: small.projection.thread.createdAt,
              updatedAt: small.projection.thread.createdAt,
              type: "assistant_message",
              messageId: MessageId.make("oversize-message"),
              text: "x".repeat(4 * 1024 * 1024 + 1),
              streaming: false,
            },
          ],
        },
      };
      const saving = yield* Effect.forkChild(cache.saveThread(oversized));
      yield* TestClock.adjust("10 millis");
      yield* Fiber.join(saving);
      expect(yield* cache.loadThread(small.projection.thread.id)).toEqual(Option.none());
      yield* cache.saveThread(small);
      expect(yield* cache.loadThread(small.projection.thread.id)).toEqual(Option.some(small));
    }),
  );
});
