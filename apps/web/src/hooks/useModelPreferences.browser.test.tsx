import { useAtomValue } from "@effect/atom-react";
import type { RpcInput, RpcSuccess } from "@t3tools/client-runtime/single-server/rpc";
import {
  AuthSettingsWriteScope,
  DEFAULT_CLIENT_SETTINGS,
  ProviderInstanceId,
  WS_METHODS,
  type ServerSettings,
  type ServerSettingsPatch,
} from "@t3tools/contracts/single-server";
import { applyServerSettingsPatch } from "@t3tools/shared/serverSettings";
import * as Effect from "effect/Effect";
import * as Queue from "effect/Queue";
import { AsyncResult } from "effect/reactivity";
import { useState } from "react";
import { describe, expect, it, vi } from "vite-plus/test";
import { page } from "vite-plus/test/browser";

import "~/index.css";
import { ToastProvider } from "~/components/ui/toast";
import { AppAtomRegistryProvider } from "~/rpc/atomRegistry";
import { server, serverSettingsAtom } from "~/state/server";
import { useServerScope } from "~/state/session";
import { answerRpc, installFakeServer } from "../../test/fakeServer";
import { act, render } from "../../test/render";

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
    import("../../test/fakeServer"),
    import("effect/Layer"),
  ]);
  return {
    ...actual,
    sessionLayer: () => Layer.succeed(actual.RpcSessionFactory, fakeSessionFactory),
  };
});

import {
  __resetClientSettingsPersistenceForTests,
  CLIENT_SETTINGS_STORAGE_KEY,
  getClientSettings,
  useToggleServerModelFavorite,
  useUpdateServerModelPreferences,
} from "./useSettings";

const provider = ProviderInstanceId.make("codex_work");
const savedSettings = {
  ...DEFAULT_CLIENT_SETTINGS,
  timestampFormat: "12-hour" as const,
  favorites: [{ provider, model: "gpt-5.6" }],
  providerModelPreferences: {
    [provider]: { hiddenModels: ["saved-hidden"], modelOrder: ["saved-order"] },
  },
};
const edit: ServerSettingsPatch = {
  setModelFavorites: [{ provider, model: "new", favorite: true }],
  setModelsHidden: [{ provider, model: "new", hidden: true }],
};
type Preferences = Pick<ServerSettings, "favorites" | "providerModelPreferences">;
const serverOwned: Preferences = {
  favorites: [{ provider, model: "server-owned" }],
  providerModelPreferences: {
    [provider]: { hiddenModels: ["server-hidden"], modelOrder: ["server-order"] },
  },
};

function PreferencesProbe(props: { toggle: boolean; track: (operation: Promise<void>) => void }) {
  const update = useUpdateServerModelPreferences();
  const toggle = useToggleServerModelFavorite();
  const config = useAtomValue(server.configValueAtom);
  const settings = useAtomValue(serverSettingsAtom);
  const canWrite = useServerScope(AuthSettingsWriteScope);
  const [phase, setPhase] = useState("idle");
  const [acknowledged, setAcknowledged] = useState(false);
  const [rejection, setRejection] = useState("");
  const run = async () => {
    setPhase("pending");
    try {
      if (props.toggle) {
        await toggle(provider, "gpt-5.6");
      } else {
        const result = await update(edit);
        setAcknowledged(result !== undefined && AsyncResult.isSuccess(result));
      }
    } catch (error) {
      setRejection(error instanceof Error ? error.message : String(error));
    } finally {
      setPhase("settled");
    }
  };
  return (
    <>
      <output aria-label="Server settings connection">
        {config && canWrite ? "ready" : "pending"}
      </output>
      <output aria-label="Server favorites">{JSON.stringify(settings.favorites)}</output>
      <button disabled={!config || !canWrite} onClick={() => props.track(run())}>
        Edit model preferences
      </button>
      <output aria-label="Preference operation">{phase}</output>
      <output aria-label="Preference acknowledgement">{String(acknowledged)}</output>
      <output aria-label="Preference rejection">{rejection}</output>
    </>
  );
}

async function setup(
  options: {
    initial?: Preferences;
    failRead?: Error;
    holdReply?: boolean;
    toggle?: boolean;
  } = {},
) {
  await using stack = new AsyncDisposableStack();
  const storage = window.localStorage;
  const previous = storage.getItem(CLIENT_SETTINGS_STORAGE_KEY);
  __resetClientSettingsPersistenceForTests();
  stack.defer(() => {
    __resetClientSettingsPersistenceForTests();
    if (previous === null) storage.removeItem(CLIENT_SETTINGS_STORAGE_KEY);
    else storage.setItem(CLIENT_SETTINGS_STORAGE_KEY, previous);
  });
  storage.setItem(CLIENT_SETTINGS_STORAGE_KEY, JSON.stringify(savedSettings));
  const originalGet = Storage.prototype.getItem;
  const originalSet = Storage.prototype.setItem;
  const reads: string[] = [];
  const localWrites: string[] = [];
  let failure = options.failRead;
  stack.use(
    vi.spyOn(Storage.prototype, "getItem").mockImplementation(function (
      this: Storage,
      key: string,
    ) {
      if (this === storage && key === CLIENT_SETTINGS_STORAGE_KEY) {
        reads.push(key);
        if (failure !== undefined) {
          const error = failure;
          failure = undefined;
          throw error;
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
      if (this === storage && key === CLIENT_SETTINGS_STORAGE_KEY) localWrites.push(value);
      return originalSet.call(this, key, value);
    }),
  );
  const transport = stack.use(installFakeServer([], { providers: [] }));
  transport.config = {
    ...transport.config,
    settings: {
      ...transport.config.settings,
      ...(options.initial ?? { favorites: null, providerModelPreferences: null }),
    },
  };
  const requests: RpcInput<typeof WS_METHODS.serverUpdateSettings>[] = [];
  const pending = new Set<() => void>();
  const arrived = Promise.withResolvers<void>();
  const operations: Promise<void>[] = [];
  const publish = () => {
    expect(transport.configSubscribers.size).toBeGreaterThan(0);
    for (const queue of transport.configSubscribers) {
      expect(
        Queue.offerUnsafe(queue, {
          version: 1,
          type: "snapshot",
          config: transport.config,
        }),
      ).toBe(true);
    }
  };
  // This is the typed external server write seam. The real shared patch applier
  // enforces current server ownership; all expected preference data below is literal.
  const commit = (
    input: RpcInput<typeof WS_METHODS.serverUpdateSettings>,
  ): RpcSuccess<typeof WS_METHODS.serverUpdateSettings> => {
    const { projectSettingsOverrides, ...patch } = input.patch;
    if (projectSettingsOverrides !== undefined) {
      throw new Error("The model preference fixture does not accept project settings overrides.");
    }
    transport.config = {
      ...transport.config,
      settings: applyServerSettingsPatch(transport.config.settings, patch),
    };
    publish();
    return transport.config.settings;
  };
  stack.use(
    answerRpc(WS_METHODS.serverUpdateSettings, (input) =>
      Effect.callback<RpcSuccess<typeof WS_METHODS.serverUpdateSettings>>((resume) => {
        requests.push(input);
        const reply = () => {
          if (!pending.delete(reply)) return;
          resume(Effect.succeed(commit(input)));
        };
        pending.add(reply);
        arrived.resolve();
        if (!options.holdReply) reply();
        return Effect.sync(() => {
          pending.delete(reply);
        });
      }),
    ),
  );
  const screen = stack.use(
    await render(
      <AppAtomRegistryProvider>
        <ToastProvider>
          <PreferencesProbe
            toggle={options.toggle ?? false}
            track={(operation) => operations.push(operation)}
          />
        </ToastProvider>
      </AppAtomRegistryProvider>,
    ),
  );
  // Also on an assertion/ready-wait failure: replies and actual public hook
  // operations settle before render/transport disposal or the approved reset.
  stack.defer(async () => {
    for (const reply of pending) reply();
    await Promise.all(operations);
  });
  await expect
    .element(screen.getByRole("status", { name: "Server settings connection" }))
    .toHaveTextContent("ready");
  expect(reads).toEqual([]);
  expect(requests).toEqual([]);
  const ownership = stack.move();
  return {
    screen,
    requests,
    reads,
    localWrites,
    arrived: arrived.promise,
    acknowledge: () => {
      for (const reply of pending) reply();
    },
    publishOtherOwner: () =>
      act(() => {
        transport.config = {
          ...transport.config,
          settings: { ...transport.config.settings, ...serverOwned },
        };
        publish();
      }),
    persisted: () => transport.config.settings,
    [Symbol.asyncDispose]: () => ownership.disposeAsync(),
  };
}

// Real hook/command/registry integration with synthetic RPC replies only. No
// provider/model/account work or legacy settings keys are involved.
describe("current V2 model preference updates", () => {
  it("prepares the public updater without overwriting another client's acknowledged preferences", async () => {
    await using fixture = await setup({ holdReply: true });
    const { screen } = fixture;
    await screen.getByRole("button", { name: "Edit model preferences" }).click();
    await fixture.arrived;
    expect(fixture.requests).toEqual([
      {
        patch: {
          migrateModelPreferences: {
            favorites: [{ provider, model: "gpt-5.6" }],
            providerModelPreferences: {
              [provider]: { hiddenModels: ["saved-hidden"], modelOrder: ["saved-order"] },
            },
          },
          setModelFavorites: [{ provider, model: "new", favorite: true }],
          setModelsHidden: [{ provider, model: "new", hidden: true }],
        },
      },
    ]);
    expect(fixture.reads).toEqual([CLIENT_SETTINGS_STORAGE_KEY]);
    await expect
      .element(screen.getByRole("status", { name: "Preference acknowledgement" }))
      .toHaveTextContent("false");

    await fixture.publishOtherOwner();
    await expect
      .element(screen.getByRole("status", { name: "Server favorites" }))
      .toHaveTextContent(JSON.stringify([{ provider, model: "server-owned" }]));
    await act(() => fixture.acknowledge());
    await expect
      .element(screen.getByRole("status", { name: "Preference operation" }))
      .toHaveTextContent("settled");
    await expect
      .element(screen.getByRole("status", { name: "Preference acknowledgement" }))
      .toHaveTextContent("true");
    expect(fixture.persisted().favorites).toEqual([
      { provider, model: "server-owned" },
      { provider, model: "new" },
    ]);
    expect(fixture.persisted().providerModelPreferences).toEqual({
      [provider]: { hiddenModels: ["server-hidden", "new"], modelOrder: ["server-order"] },
    });
    expect(fixture.localWrites).toEqual([]);
  });

  it("settles a failed current V2 read without a write RPC or success acknowledgement", async () => {
    const failure = new Error("storage unavailable");
    await using fixture = await setup({ failRead: failure });
    const { screen } = fixture;
    await screen.getByRole("button", { name: "Edit model preferences" }).click();
    await expect
      .element(screen.getByRole("status", { name: "Preference operation" }))
      .toHaveTextContent("settled");
    expect(fixture.requests).toEqual([]);
    expect(fixture.reads).toEqual([CLIENT_SETTINGS_STORAGE_KEY]);
    expect(fixture.localWrites).toEqual([]);
    expect(getClientSettings()).toBe(DEFAULT_CLIENT_SETTINGS);
    await expect
      .element(screen.getByRole("status", { name: "Preference acknowledgement" }))
      .toHaveTextContent("false");
    await expect
      .element(
        page.getByText("Could not load saved model preferences. Try again.", { exact: true }),
      )
      .toBeVisible();
  });

  it.each([
    {
      label: "non-empty",
      initial: serverOwned,
      expected: {
        favorites: [
          { provider, model: "server-owned" },
          { provider, model: "new" },
        ],
        providerModelPreferences: {
          [provider]: { hiddenModels: ["server-hidden", "new"], modelOrder: ["server-order"] },
        },
      },
    },
    {
      label: "empty",
      initial: { favorites: [], providerModelPreferences: {} },
      expected: {
        favorites: [{ provider, model: "new" }],
        providerModelPreferences: { [provider]: { hiddenModels: ["new"], modelOrder: [] } },
      },
    },
  ])(
    "edits $label server-owned preferences without reading client storage",
    async ({ initial, expected }) => {
      await using fixture = await setup({
        initial,
        failRead: new Error("Server-owned preferences must not read client storage"),
      });
      const { screen } = fixture;
      await screen.getByRole("button", { name: "Edit model preferences" }).click();
      await expect
        .element(screen.getByRole("status", { name: "Preference operation" }))
        .toHaveTextContent("settled");
      await expect
        .element(screen.getByRole("status", { name: "Preference acknowledgement" }))
        .toHaveTextContent("true");
      expect(fixture.requests).toEqual([{ patch: edit }]);
      expect(fixture.reads).toEqual([]);
      expect(fixture.localWrites).toEqual([]);
      expect(fixture.persisted().favorites).toEqual(expected.favorites);
      expect(fixture.persisted().providerModelPreferences).toEqual(
        expected.providerModelPreferences,
      );
      expect(getClientSettings()).toBe(DEFAULT_CLIENT_SETTINGS);
    },
  );

  it("removes a saved current V2 favorite through the public toggle without losing hidden models or order", async () => {
    await using fixture = await setup({ toggle: true });
    const { screen } = fixture;
    await screen.getByRole("button", { name: "Edit model preferences" }).click();
    await expect
      .element(screen.getByRole("status", { name: "Preference operation" }))
      .toHaveTextContent("settled");
    expect(fixture.requests).toEqual([
      {
        patch: {
          migrateModelPreferences: {
            favorites: [{ provider, model: "gpt-5.6" }],
            providerModelPreferences: {
              [provider]: { hiddenModels: ["saved-hidden"], modelOrder: ["saved-order"] },
            },
          },
          setModelFavorites: [{ provider, model: "gpt-5.6", favorite: false }],
        },
      },
    ]);
    expect(fixture.persisted().favorites).toEqual([]);
    expect(fixture.persisted().providerModelPreferences).toEqual({
      [provider]: { hiddenModels: ["saved-hidden"], modelOrder: ["saved-order"] },
    });
    expect(fixture.reads).toEqual([CLIENT_SETTINGS_STORAGE_KEY]);
    expect(fixture.localWrites).toEqual([]);
  });
});
