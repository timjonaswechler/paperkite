import { expect, it } from "@effect/vitest";
import { ServerCacheStore } from "@t3tools/client-runtime/single-server/platform/persistence";
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import { vi } from "vite-plus/test";
import * as Storage from "../connection/storage";

it.effect(
  "persists an origin-local singleton snapshot without opening any previous browser format",
  () =>
    Effect.gen(function* () {
      using opened = vi.spyOn(indexedDB, "open");
      using enumerated = vi.spyOn(indexedDB, "databases");
      using deleted = vi.spyOn(indexedDB, "deleteDatabase");
      const cache = Context.get(yield* Layer.build(Layer.fresh(Storage.layer)), ServerCacheStore);
      const snapshot = {
        schemaVersion: 1,
        snapshotSequence: 17,
        projects: [],
        threads: [],
        archivedThreads: [],
      };
      const origin = {
        serverVersion: "0.0.0-test",
        databaseMigration: 2,
        omitIdleSubagents: true,
        omitOlderSettled: true,
        snapshotAt: 1234,
      };
      yield* cache.saveShell(snapshot, origin);
      const reopened = Context.get(
        yield* Layer.build(Layer.fresh(Storage.layer)),
        ServerCacheStore,
      );
      expect(yield* reopened.loadShell()).toEqual(Option.some({ ...snapshot, origin }));
      expect(enumerated).not.toHaveBeenCalled();
      expect(deleted).not.toHaveBeenCalled();
      expect(opened.mock.calls.map(([name]) => name)).toEqual([
        "paperkite:single-server-v2:cache:v1",
        "paperkite:single-server-v2:cache:v1",
      ]);
      const database = yield* Effect.callback<IDBDatabase>((resume) => {
        const request = indexedDB.open(Storage.DATABASE_NAME);
        request.addEventListener("success", () => resume(Effect.succeed(request.result)));
      });
      const keys = yield* Effect.callback<IDBValidKey[]>((resume) => {
        const request = database.transaction("shell", "readonly").objectStore("shell").getAllKeys();
        request.addEventListener("success", () => resume(Effect.succeed(request.result)));
      });
      expect(keys).toEqual(["snapshot"]);
      expect(Array.from(database.objectStoreNames)).toEqual(["config", "shell", "threads"]);
      database.close();
    }).pipe(Effect.scoped),
);
