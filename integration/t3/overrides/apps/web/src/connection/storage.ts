import {
  ServerCacheStore,
  type CacheError,
  type ShellCacheOrigin,
} from "@t3tools/client-runtime/single-server/platform/persistence";
import type {
  OrchestrationV2ShellSnapshot,
  OrchestrationV2ThreadDetailSnapshot,
  ServerConfig,
  ThreadId,
} from "@t3tools/contracts/single-server";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as Semaphore from "effect/Semaphore";
import {
  decodeConfig,
  decodeShell,
  decodeThread,
  encodeConfig,
  makeCacheEncoders,
} from "./cacheEncoding";

export const DATABASE_NAME = "paperkite:single-server-v2:cache:v1";
const STORES = ["shell", "threads", "config"] as const;
type Store = (typeof STORES)[number];
const cacheError = (cause: unknown): CacheError => ({ message: String(cause) });

const openDatabase = Effect.callback<IDBDatabase, CacheError>((resume) => {
  try {
    const request = indexedDB.open(DATABASE_NAME, 1);
    request.addEventListener("upgradeneeded", () => {
      for (const store of STORES) request.result.createObjectStore(store);
    });
    request.addEventListener("error", () => resume(Effect.fail(cacheError(request.error))));
    request.addEventListener("success", () => resume(Effect.succeed(request.result)));
  } catch (cause) {
    resume(Effect.fail(cacheError(cause)));
  }
});

const make = Effect.gen(function* () {
  const lock = yield* Semaphore.make(1);
  let database: IDBDatabase | undefined;
  const close = Effect.sync(() => {
    database?.close();
    database = undefined;
  });
  yield* Effect.addFinalizer(() => close);
  const getDatabase = lock.withPermits(1)(
    Effect.suspend(() =>
      database
        ? Effect.succeed(database)
        : openDatabase.pipe(
            Effect.tap((opened) =>
              Effect.sync(() => {
                database = opened;
                const forget = () => {
                  if (database === opened) database = undefined;
                };
                opened.addEventListener("close", forget);
                opened.addEventListener("versionchange", () => {
                  forget();
                  opened.close();
                });
              }),
            ),
          ),
    ),
  );

  const transaction = <A>(
    store: Store,
    mode: IDBTransactionMode,
    run: (objectStore: IDBObjectStore, setResult: (value: A) => void) => void,
  ) => {
    const attempt = Effect.flatMap(getDatabase, (opened) =>
      Effect.callback<A, CacheError>((resume) => {
        try {
          let result: A;
          const tx = opened.transaction(store, mode);
          tx.addEventListener("abort", () =>
            resume(Effect.fail(cacheError(tx.error ?? "IndexedDB transaction aborted."))),
          );
          tx.addEventListener("complete", () => resume(Effect.succeed(result)));
          run(tx.objectStore(store), (value) => {
            result = value;
          });
        } catch (cause) {
          if (
            cause instanceof DOMException &&
            cause.name === "InvalidStateError" &&
            database === opened
          )
            database = undefined;
          resume(Effect.fail(cacheError(cause)));
        }
      }),
    );
    return attempt.pipe(
      Effect.catchIf(
        (error) => error.message.includes("InvalidStateError"),
        () => attempt,
      ),
    );
  };
  const read = (store: Store, key: IDBValidKey) =>
    transaction<unknown>(store, "readonly", (objectStore, set) => {
      const request = objectStore.get(key);
      request.addEventListener("success", () => set(request.result));
    });
  const write = (
    store: Store,
    key: IDBValidKey,
    value: string | undefined,
    isCurrent: () => boolean = () => true,
  ) =>
    transaction<void>(store, "readwrite", (objectStore, set) => {
      if (isCurrent()) {
        if (value === undefined) objectStore.delete(key);
        else objectStore.put(value, key);
      }
      set(undefined);
    });
  const load = <A, E>(
    store: Store,
    key: IDBValidKey,
    decode: (raw: unknown) => Effect.Effect<A, E>,
  ) =>
    read(store, key).pipe(
      Effect.flatMap((raw) =>
        raw === undefined ? Effect.succeed(Option.none<A>()) : decode(raw).pipe(Effect.option),
      ),
    );
  const encoders = makeCacheEncoders();
  let ticket = 0;
  const writes = new Map<string, number>();
  const begin = (key: string) => {
    const current = ++ticket;
    writes.set(key, current);
    return () => writes.get(key) === current;
  };
  return ServerCacheStore.of({
    loadShell: Effect.fn("ServerCacheStore.loadShell")(() =>
      load("shell", "snapshot", decodeShell).pipe(
        Effect.map(
          Option.map(({ snapshot, origin }) => ({ ...snapshot, ...(origin ? { origin } : {}) })),
        ),
      ),
    ),
    saveShell: Effect.fn("ServerCacheStore.saveShell")(function* (
      snapshot: OrchestrationV2ShellSnapshot,
      origin?: ShellCacheOrigin,
    ) {
      const isCurrent = begin("shell");
      const raw = yield* encoders
        .shell({ version: 1, snapshot, ...(origin ? { origin } : {}) })
        .pipe(Effect.mapError(cacheError));
      yield* write("shell", "snapshot", raw, isCurrent);
    }),
    loadThread: Effect.fn("ServerCacheStore.loadThread")((threadId: ThreadId) =>
      load("threads", threadId, decodeThread).pipe(
        Effect.map(
          Option.flatMap(({ snapshot }) =>
            snapshot.projection.thread.id === threadId ? Option.some(snapshot) : Option.none(),
          ),
        ),
      ),
    ),
    saveThread: Effect.fn("ServerCacheStore.saveThread")(function* (
      snapshot: OrchestrationV2ThreadDetailSnapshot,
    ) {
      const threadId = snapshot.projection.thread.id;
      const isCurrent = begin(`thread:${threadId}`);
      const raw = yield* encoders
        .thread({ version: 1, snapshot })
        .pipe(Effect.mapError(cacheError));
      yield* write("threads", threadId, Option.getOrUndefined(raw), isCurrent);
    }),
    removeThread: Effect.fn("ServerCacheStore.removeThread")(function* (threadId: ThreadId) {
      const isCurrent = begin(`thread:${threadId}`);
      yield* write("threads", threadId, undefined, isCurrent);
    }),
    loadServerConfig: Effect.fn("ServerCacheStore.loadServerConfig")(() =>
      load("config", "config", decodeConfig).pipe(Effect.map(Option.map(({ config }) => config))),
    ),
    saveServerConfig: Effect.fn("ServerCacheStore.saveServerConfig")(function* (
      config: ServerConfig,
    ) {
      const isCurrent = begin("config");
      const raw = yield* encodeConfig({ version: 1, config }).pipe(Effect.mapError(cacheError));
      yield* write("config", "config", raw, isCurrent);
    }),
  });
});
export const layer = Layer.effect(ServerCacheStore, make);
