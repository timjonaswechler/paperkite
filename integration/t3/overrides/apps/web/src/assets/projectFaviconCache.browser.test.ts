import { expect, it, vi } from "vite-plus/test";

const databaseName = "paperkite:single-server-v2:project-favicons:v1";

function opened(name: string, version: number, initialize: (database: IDBDatabase) => void) {
  return new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open(name, version);
    request.onupgradeneeded = () => initialize(request.result);
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

function completed(transaction: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    transaction.oncomplete = () => resolve();
    transaction.onabort = () => reject(transaction.error);
  });
}

function result<A>(request: IDBRequest<A>): Promise<A> {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

it("uses a fresh origin-scoped image database and leaves the old database and its stores unread and untouched", async () => {
  using fixture = new DisposableStack();
  const legacy = await opened("t3code:project-favicons", 2, (database) => {
    database.createObjectStore("images");
    database.createObjectStore("unrelated");
  });
  fixture.defer(() => legacy.close());
  const transaction = legacy.transaction("images", "readwrite");
  transaction.objectStore("images").put({ sentinel: "old image, never import" }, "sentinel");
  await completed(transaction);

  using opens = vi.spyOn(indexedDB, "open");
  using deletes = vi.spyOn(IDBDatabase.prototype, "deleteObjectStore");
  using transactions = vi.spyOn(IDBDatabase.prototype, "transaction");
  using reads = vi.spyOn(Storage.prototype, "getItem");
  using _fetch = vi
    .spyOn(globalThis, "fetch")
    .mockResolvedValue(
      new Response(new Uint8Array([1, 2, 3]), { headers: { "content-type": "image/png" } }),
    );
  const { projectFaviconCache } = await import("./projectFaviconCache");
  expect(
    await projectFaviconCache.resolve(
      { cwd: "/actual:folder", faviconPath: "icon.png" },
      "https://fixture.invalid/v1-icon.png",
      new AbortController().signal,
    ),
  ).toBe("data:image/png;base64,AQID");
  await projectFaviconCache.flush();

  const database = await opened(databaseName, 1, () => {
    throw new Error("Product did not create its cache");
  });
  fixture.defer(() => database.close());
  expect(opens.mock.calls.every(([name, version]) => name === databaseName && version === 1)).toBe(
    true,
  );
  expect(await result(database.transaction("images").objectStore("images").getAllKeys())).toEqual([
    '["/actual:folder","icon.png"]',
  ]);
  expect(reads).not.toHaveBeenCalled();
  expect(deletes).not.toHaveBeenCalled();
  await projectFaviconCache.clearAll();
  expect(await result(database.transaction("images").objectStore("images").getAllKeys())).toEqual(
    [],
  );
  expect(
    transactions.mock.contexts.every(
      (database) => database instanceof IDBDatabase && database.name === databaseName,
    ),
  ).toBe(true);
  expect([...legacy.objectStoreNames]).toEqual(["images", "unrelated"]);
  expect(await result(legacy.transaction("images").objectStore("images").get("sentinel"))).toEqual({
    sentinel: "old image, never import",
  });
});
