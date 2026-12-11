import {
  ClientSettingsSchema,
  DEFAULT_CLIENT_SETTINGS,
  DEFAULT_SERVER_SETTINGS,
  ProviderInstanceId,
  type ClientSettings,
} from "@t3tools/contracts/single-server";
import { applyServerSettingsPatch } from "@t3tools/shared/serverSettings";
import * as Schema from "effect/Schema";
import { describe, expect, it, vi } from "vite-plus/test";

import {
  __resetClientSettingsPersistenceForTests,
  CLIENT_SETTINGS_STORAGE_KEY,
  ensureClientSettingsHydrated,
  getClientSettings,
  persistClientSettingsPatch,
  persistClientSettingsUpdate,
  prepareModelPreferencesPatch,
} from "./useSettings";

const decodeStoredSettings = Schema.decodeUnknownSync(Schema.fromJsonString(ClientSettingsSchema));

async function settingsScope(seed: ClientSettings = DEFAULT_CLIENT_SETTINGS) {
  await using stack = new AsyncDisposableStack();
  const storage = window.localStorage;
  const previous = storage.getItem(CLIENT_SETTINGS_STORAGE_KEY);
  __resetClientSettingsPersistenceForTests();
  stack.defer(() => {
    // Approved lifecycle reset of this isolated singleton, not registry/module caches.
    __resetClientSettingsPersistenceForTests();
    if (previous === null) storage.removeItem(CLIENT_SETTINGS_STORAGE_KEY);
    else storage.setItem(CLIENT_SETTINGS_STORAGE_KEY, previous);
  });
  storage.setItem(CLIENT_SETTINGS_STORAGE_KEY, JSON.stringify(seed));
  const originalGet = Storage.prototype.getItem;
  const originalSet = Storage.prototype.setItem;
  const reads: string[] = [];
  const writes: string[] = [];
  let readFailure: Error | null = null;
  stack.use(
    vi.spyOn(Storage.prototype, "getItem").mockImplementation(function (
      this: Storage,
      key: string,
    ) {
      if (this === storage && key === CLIENT_SETTINGS_STORAGE_KEY) {
        reads.push(key);
        if (readFailure !== null) {
          const failure = readFailure;
          readFailure = null;
          throw failure;
        }
      }
      return originalGet.call(this, key);
    }),
  );
  stack.use(
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(function (
      this: Storage,
      key: string,
      value: string,
    ) {
      if (this === storage && key === CLIENT_SETTINGS_STORAGE_KEY) writes.push(value);
      return originalSet.call(this, key, value);
    }),
  );
  const releases: Array<() => void> = [];
  const settlements: Promise<void>[] = [];
  // Registered last: release and settle actual owned operations BEFORE restoring
  // spies, resetting publication state, or restoring this one storage key.
  stack.defer(async () => {
    for (const release of releases) release();
    await Promise.all(settlements);
  });
  const ownership = stack.move();
  return {
    reads,
    writtenSettings: () => writes.map((value) => decodeStoredSettings(value)),
    failNextRead: (failure: Error) => {
      readFailure = failure;
    },
    write: (settings: ClientSettings) =>
      storage.setItem(CLIENT_SETTINGS_STORAGE_KEY, JSON.stringify(settings)),
    track<A>(operation: Promise<A>): Promise<A> {
      // Cleanup observes settlement without swallowing the original result the
      // test awaits/asserts, including identity of an original thrown Error.
      settlements.push(
        operation.then(
          () => undefined,
          () => undefined,
        ),
      );
      return operation;
    },
    blockWrite() {
      const blocked = Promise.withResolvers<void>();
      releases.push(() => blocked.resolve());
      return blocked;
    },
    [Symbol.asyncDispose]: () => ownership.disposeAsync(),
  };
}

// Actual synchronous WebStorage reads, followed by the public asynchronous
// hydration PUBLICATION boundary. No arbitrary delayed Storage IO is claimed.
describe("client settings hydration", () => {
  const savedSettings = {
    ...DEFAULT_CLIENT_SETTINGS,
    timestampFormat: "12-hour" as const,
    favorites: [{ provider: ProviderInstanceId.make("codex_work"), model: "gpt-5.6" }],
  };
  const onboardingCompletedAt = "2026-09-05T12:00:00.000Z";
  const complete = (current: ClientSettings) => ({ ...current, onboardingCompletedAt });

  it("waits for saved model preferences before applying the first server edit", async () => {
    const provider = ProviderInstanceId.make("codex_work");
    await using scope = await settingsScope({
      ...savedSettings,
      providerModelPreferences: {
        [provider]: { hiddenModels: ["saved-hidden"], modelOrder: ["saved-order"] },
      },
    });
    const patch = scope.track(
      prepareModelPreferencesPatch(DEFAULT_SERVER_SETTINGS, {
        setModelFavorites: [{ provider, model: "new", favorite: true }],
        setModelsHidden: [{ provider, model: "new", hidden: true }],
      }),
    );
    expect(getClientSettings()).toBe(DEFAULT_CLIENT_SETTINGS);
    expect(scope.writtenSettings()).toEqual([]);
    const edited = applyServerSettingsPatch(DEFAULT_SERVER_SETTINGS, await patch);
    expect(edited.favorites).toEqual([...savedSettings.favorites, { provider, model: "new" }]);
    expect(edited.providerModelPreferences?.[provider]).toEqual({
      hiddenModels: ["saved-hidden", "new"],
      modelOrder: ["saved-order"],
    });
    expect(scope.reads).toEqual([CLIENT_SETTINGS_STORAGE_KEY]);
    expect(scope.writtenSettings()).toEqual([]);
  });

  // The historical case name stays; only the CURRENT V2 exported key is read.
  it("does not prepare a model preference write after a failed legacy read", async () => {
    await using scope = await settingsScope(savedSettings);
    const failure = new Error("storage unavailable");
    using _errors = vi.spyOn(console, "error").mockImplementation(() => undefined);
    scope.failNextRead(failure);
    await expect(
      scope.track(
        prepareModelPreferencesPatch(DEFAULT_SERVER_SETTINGS, {
          setProviderModelOrder: {
            provider: ProviderInstanceId.make("codex_work"),
            modelOrder: [],
          },
        }),
      ),
    ).rejects.toBe(failure);
    expect(scope.reads).toEqual([CLIENT_SETTINGS_STORAGE_KEY]);
    expect(getClientSettings()).toBe(DEFAULT_CLIENT_SETTINGS);
    expect(scope.writtenSettings()).toEqual([]);
  });

  it("rejects completion after a failed read and preserves saved preferences on retry", async () => {
    await using scope = await settingsScope(savedSettings);
    const failure = new Error("storage unavailable");
    using _errors = vi.spyOn(console, "error").mockImplementation(() => undefined);
    scope.failNextRead(failure);

    await expect(scope.track(persistClientSettingsUpdate(complete))).rejects.toBe(failure);
    expect(scope.writtenSettings()).toEqual([]);
    expect(getClientSettings()).toBe(DEFAULT_CLIENT_SETTINGS);

    const completedSettings = { ...savedSettings, onboardingCompletedAt };
    await expect(scope.track(persistClientSettingsUpdate(complete))).resolves.toEqual(
      completedSettings,
    );
    expect(scope.writtenSettings()).toEqual([completedSettings]);
    expect(scope.reads).toHaveLength(2);
  });

  it("holds patches until a pending read supplies the saved preferences", async () => {
    await using scope = await settingsScope(savedSettings);
    const hydration = scope.track(ensureClientSettingsHydrated());
    const patch = scope.track(persistClientSettingsPatch({ wordWrap: false }));
    expect(getClientSettings()).toBe(DEFAULT_CLIENT_SETTINGS);
    expect(scope.writtenSettings()).toEqual([]);

    await hydration;
    await patch;
    expect(scope.writtenSettings()).toEqual([{ ...savedSettings, wordWrap: false }]);
    expect(scope.reads).toHaveLength(1);
  });

  it("preserves patch order across hydration and a blocked completion write", async () => {
    await using scope = await settingsScope(savedSettings);
    const blockedWrite = scope.blockWrite();
    const completionWriteStarted = Promise.withResolvers<void>();
    let durableSettings: ClientSettings = savedSettings;
    const persist = vi
      .fn<(settings: ClientSettings) => Promise<void>>()
      .mockImplementationOnce(async (settings) => {
        completionWriteStarted.resolve();
        await blockedWrite.promise;
        scope.write(settings);
        durableSettings = settings;
      })
      .mockImplementation(async (settings) => {
        scope.write(settings);
        durableSettings = settings;
      });

    const completion = scope.track(persistClientSettingsUpdate(complete, persist));
    scope.track(persistClientSettingsPatch({ wordWrap: false }, persist));
    expect(getClientSettings()).toBe(DEFAULT_CLIENT_SETTINGS);
    expect(persist).not.toHaveBeenCalled();
    await completionWriteStarted.promise;
    scope.track(persistClientSettingsPatch({ wordWrap: true }, persist));
    const finalWrite = scope.track(persistClientSettingsUpdate((current) => current, persist));

    blockedWrite.resolve();
    await completion;
    await finalWrite;

    const expected = { ...savedSettings, onboardingCompletedAt, wordWrap: true };
    expect(getClientSettings()).toEqual(expected);
    expect(durableSettings).toEqual(expected);
  });
});

describe("persistClientSettingsPatch", () => {
  it("waits for settings writes in request order", async () => {
    await using scope = await settingsScope();
    await scope.track(ensureClientSettingsHydrated());
    const blocked = scope.blockWrite();
    const firstStarted = Promise.withResolvers<void>();
    const persist = vi
      .fn<(settings: ClientSettings) => Promise<void>>()
      .mockImplementationOnce(async (settings) => {
        firstStarted.resolve();
        await blocked.promise;
        scope.write(settings);
      })
      .mockImplementation(async (settings) => {
        scope.write(settings);
      });

    const firstSettings = { ...DEFAULT_CLIENT_SETTINGS, snapShotFlash: false };
    const secondSettings = { ...firstSettings, snapShotPlaySound: false };
    const first = scope.track(persistClientSettingsPatch({ snapShotFlash: false }, persist));
    await firstStarted.promise;
    const second = scope.track(persistClientSettingsPatch({ snapShotPlaySound: false }, persist));

    expect(persist).toHaveBeenCalledTimes(1);
    expect(getClientSettings()).toEqual(secondSettings);
    blocked.resolve();
    await Promise.all([first, second]);

    expect(persist).toHaveBeenNthCalledWith(1, firstSettings);
    expect(persist).toHaveBeenNthCalledWith(2, secondSettings);
  });

  // regression: #35010 a save in one tab reverted settings another tab saved after it loaded
  it("keeps a setting another tab saved after this tab loaded", async () => {
    await using scope = await settingsScope();
    await scope.track(ensureClientSettingsHydrated());
    const otherTabSettings = { ...DEFAULT_CLIENT_SETTINGS, timestampFormat: "12-hour" as const };
    scope.write(otherTabSettings);
    window.dispatchEvent(
      new StorageEvent("storage", {
        key: CLIENT_SETTINGS_STORAGE_KEY,
        storageArea: window.localStorage,
        newValue: JSON.stringify(otherTabSettings),
      }),
    );

    await scope.track(persistClientSettingsPatch({ wordWrap: false }));

    expect(scope.writtenSettings().at(-1)).toEqual({ ...otherTabSettings, wordWrap: false });
  });
});

describe("persistClientSettingsUpdate", () => {
  it("publishes the update only after persistence succeeds", async () => {
    await using scope = await settingsScope();
    await scope.track(ensureClientSettingsHydrated());
    const persistence = scope.blockWrite();
    const started = Promise.withResolvers<void>();
    const setClientSettings = vi.fn(async (settings: ClientSettings) => {
      started.resolve();
      await persistence.promise;
      scope.write(settings);
    });

    const pending = scope.track(
      persistClientSettingsUpdate(
        (current) => ({ ...current, timestampFormat: "12-hour" }),
        setClientSettings,
      ),
    );
    await started.promise;

    expect(getClientSettings().timestampFormat).toBe(DEFAULT_CLIENT_SETTINGS.timestampFormat);
    persistence.resolve();
    await expect(pending).resolves.toMatchObject({ timestampFormat: "12-hour" });
    expect(getClientSettings().timestampFormat).toBe("12-hour");
  });

  it("preserves an optimistic write made while an awaited update persists", async () => {
    await using scope = await settingsScope();
    await scope.track(ensureClientSettingsHydrated());
    let durableSettings = DEFAULT_CLIENT_SETTINGS;
    const firstPersistence = scope.blockWrite();
    const started = Promise.withResolvers<void>();
    const persist = vi
      .fn<(settings: typeof DEFAULT_CLIENT_SETTINGS) => Promise<void>>()
      .mockImplementationOnce(async (settings) => {
        started.resolve();
        await firstPersistence.promise;
        scope.write(settings);
        durableSettings = settings;
      })
      .mockImplementation(async (settings) => {
        scope.write(settings);
        durableSettings = settings;
      });
    const importedProfile = { id: "profile-import", name: "Imported", kind: "persistent" as const };

    const pending = scope.track(
      persistClientSettingsUpdate(
        (current) => ({
          ...current,
          browserProfiles: [...current.browserProfiles, importedProfile],
        }),
        persist,
      ),
    );
    await started.promise;
    const patch = scope.track(persistClientSettingsPatch({ wordWrap: false }, persist));
    firstPersistence.resolve();
    await Promise.all([pending, patch]);

    expect(persist).toHaveBeenCalledTimes(3);
    expect(persist.mock.calls[1]?.[0]).toMatchObject({ wordWrap: false });
    expect(persist.mock.calls[1]?.[0].browserProfiles).toContainEqual(importedProfile);
    expect(durableSettings.wordWrap).toBe(false);
    expect(durableSettings.browserProfiles).toContainEqual(importedProfile);
    expect(getClientSettings().wordWrap).toBe(false);
    expect(getClientSettings().browserProfiles).toContainEqual(importedProfile);
  });
});

describe("onboarding completion persistence", () => {
  it("keeps onboarding incomplete after a failed save and preserves preferences on retry", async () => {
    const failure = new Error("disk full");
    const persist = vi
      .fn<(settings: typeof DEFAULT_CLIENT_SETTINGS) => Promise<void>>()
      .mockRejectedValueOnce(failure)
      .mockResolvedValue(undefined);
    const existingSettings = {
      ...DEFAULT_CLIENT_SETTINGS,
      timestampFormat: "12-hour" as const,
      favorites: [{ provider: ProviderInstanceId.make("codex_work"), model: "gpt-5.6" }],
    };
    await using scope = await settingsScope(existingSettings);
    await scope.track(ensureClientSettingsHydrated());
    const before = getClientSettings();
    expect(before).toEqual(existingSettings);
    const onboardingCompletedAt = "2026-09-01T12:00:00.000Z";
    const complete = (current: typeof DEFAULT_CLIENT_SETTINGS) => ({
      ...current,
      onboardingCompletedAt,
    });

    await expect(scope.track(persistClientSettingsUpdate(complete, persist))).rejects.toBe(failure);
    // Real JSON hydration owns a decoded snapshot; the failed save must not
    // publish a replacement, just as the original direct-seed identity guard.
    expect(getClientSettings()).toBe(before);
    expect(getClientSettings().onboardingCompletedAt).toBeNull();

    const completedSettings = { ...existingSettings, onboardingCompletedAt };
    await expect(scope.track(persistClientSettingsUpdate(complete, persist))).resolves.toEqual(
      completedSettings,
    );
    expect(getClientSettings()).toEqual(completedSettings);
    expect(persist).toHaveBeenLastCalledWith(completedSettings);
  });
});
