import { RegistryContext } from "@effect/atom-react";
import {
  DEFAULT_SERVER_SETTINGS,
  ProviderInstanceId,
  type ServerSettings,
  type ServerSettingsPatch,
} from "@t3tools/contracts/single-server";
import * as Cause from "effect/Cause";
import { AsyncResult, Atom, AtomRegistry } from "effect/reactivity";
import { applyServerSettingsPatch } from "@t3tools/shared/serverSettings";
import type { ReactNode } from "react";
import { describe, expect, it, vi } from "vite-plus/test";
import { act, render, type Screen } from "../../test/render";

const state = vi.hoisted(() => ({ persist: vi.fn() }));
vi.mock(import("~/state/server"), async (original) => {
  const actual = await original();
  const { Atom } = await import("effect/reactivity");
  const { DEFAULT_SERVER_SETTINGS } = await import("@t3tools/contracts/single-server");
  return { ...actual, serverSettingsAtom: Atom.make(DEFAULT_SERVER_SETTINGS) };
});
vi.mock(import("~/state/use-atom-command"), async (original) => ({
  ...(await original()),
  useAtomCommand: (() => state.persist) as never,
}));
import { serverSettingsAtom } from "~/state/server";
import {
  __resetClientSettingsPersistenceForTests,
  CLIENT_SETTINGS_STORAGE_KEY,
  useToggleServerModelFavorite,
  useUpdateServerModelPreferences,
} from "./useSettings";

const provider = ProviderInstanceId.make("codex_work");
const model = "gpt-6.1-sol";
const initialSettings: ServerSettings = {
  ...DEFAULT_SERVER_SETTINGS,
  favorites: [],
  providerModelPreferences: {},
};
interface Write {
  patch: ServerSettingsPatch;
  finish: (success?: boolean) => void;
}
function settingsAtom() {
  if (!Atom.isWritable<ServerSettings, ServerSettings>(serverSettingsAtom))
    throw new Error("Expected a writable test atom.");
  return serverSettingsAtom;
}
function FavoriteEditor({
  toggles,
  onClicked,
}: {
  toggles: Array<() => Promise<void>>;
  onClicked: (pending: Promise<void>) => void;
}) {
  const toggle = useToggleServerModelFavorite();
  const onClick = () => toggle(provider, model);
  toggles.push(onClick);
  return <button onClick={() => onClicked(onClick())}>Toggle favorite</button>;
}
async function setup() {
  __resetClientSettingsPersistenceForTests();
  window.localStorage.removeItem(CLIENT_SETTINGS_STORAGE_KEY);
  await using stack = new AsyncDisposableStack();
  stack.defer(() => {
    __resetClientSettingsPersistenceForTests();
    window.localStorage.removeItem(CLIENT_SETTINGS_STORAGE_KEY);
  });
  const registry = stack.adopt(AtomRegistry.make(), (value) => value.dispose());
  stack.defer(registry.mount(settingsAtom()));
  registry.set(settingsAtom(), initialSettings);
  let durable = initialSettings;
  const toggles: Array<() => Promise<void>> = [];
  const writes: Write[] = [];
  let pendingClick: Promise<void> | undefined;
  state.persist.mockReset().mockImplementation(
    ({ patch }: { patch: ServerSettingsPatch }) =>
      new Promise((resolve) => {
        writes.push({
          patch,
          finish: (success = true) => {
            if (!success) {
              resolve(AsyncResult.failure(Cause.fail(new Error("save failed"))));
              return;
            }
            durable = applyServerSettingsPatch(durable, patch);
            resolve(AsyncResult.success(durable));
          },
        });
      }),
  );
  const resources = stack.move();
  let screen: Screen | undefined;
  const show = async (ui: ReactNode) => {
    const tree = <RegistryContext.Provider value={registry}>{ui}</RegistryContext.Provider>;
    if (screen) await screen.rerender(tree);
    else screen = resources.use(await render(tree));
  };
  return {
    registry,
    toggles,
    writes,
    show,
    get durable() {
      return durable;
    },
    set durable(value: ServerSettings) {
      durable = value;
    },
    mount: () =>
      show(
        <FavoriteEditor
          toggles={toggles}
          onClicked={(pending) => {
            pendingClick = pending;
          }}
        />,
      ),
    click(): Promise<void> {
      screen!.container.querySelector("button")!.click();
      return pendingClick!;
    },
    [Symbol.asyncDispose]: () => resources.disposeAsync(),
  };
}

describe("server favorite toggles", () => {
  it.each([false, true])(
    "toggles twice before any server echo when initially favorited=%s",
    async (initiallyFavorited) => {
      await using fixture = await setup();
      const favorites = initiallyFavorited ? [{ provider, model }] : [];
      const settings = { ...initialSettings, favorites };
      fixture.registry.set(settingsAtom(), settings);
      fixture.durable = settings;
      await fixture.mount();
      const first = fixture.click();
      const second = fixture.click();
      await act(async () => {});
      expect(fixture.writes.map((write) => write.patch.setModelFavorites?.[0]?.favorite)).toEqual([
        !initiallyFavorited,
        initiallyFavorited,
      ]);
      fixture.writes[0]!.finish();
      await first;
      fixture.writes[1]!.finish();
      await second;
      expect(fixture.durable.favorites).toEqual(favorites);
    },
  );
  it("preserves an acknowledged add when a later remove fails before its echo", async () => {
    await using fixture = await setup();
    await fixture.mount();
    const first = fixture.click();
    await act(async () => {});
    fixture.writes[0]!.finish();
    await first;
    const failed = fixture.click();
    await act(async () => {});
    fixture.writes[1]!.finish(false);
    await failed;
    expect(fixture.durable.favorites).toEqual([{ provider, model }]);
    const retry = fixture.click();
    await act(async () => {});
    expect(fixture.writes[2]!.patch.setModelFavorites).toEqual([
      { provider, model, favorite: false },
    ]);
    fixture.writes[2]!.finish();
    await retry;
    expect(fixture.durable.favorites).toEqual([]);
  });
  it("reads the latest server state even when the click callback predates its echo", async () => {
    await using fixture = await setup();
    await fixture.mount();
    const previousClick = fixture.toggles.at(-1)!;
    const updated = { ...initialSettings, favorites: [{ provider, model }] };
    fixture.durable = updated;
    await act(() => fixture.registry.set(settingsAtom(), updated));
    const clicked = previousClick();
    await act(async () => {});
    fixture.writes[0]!.finish();
    await clicked;
    expect(fixture.writes[0]!.patch.setModelFavorites).toEqual([
      { provider, model, favorite: false },
    ]);
    expect(fixture.durable.favorites).toEqual([]);
  });
});

function PreferencesEditor({
  onSave,
}: {
  onSave: (pending: ReturnType<ReturnType<typeof useUpdateServerModelPreferences>>) => void;
}) {
  const save = useUpdateServerModelPreferences();
  return (
    <button
      onClick={() => onSave(save({ setModelFavorites: [{ provider, model, favorite: true }] }))}
    >
      Save preferences
    </button>
  );
}
it("does not write explicit model preferences when V2 hydration fails, and permits retry", async () => {
  await using fixture = await setup();
  fixture.registry.set(settingsAtom(), {
    ...initialSettings,
    favorites: null,
    providerModelPreferences: null,
  });
  window.localStorage.setItem(CLIENT_SETTINGS_STORAGE_KEY, "invalid JSON");
  let pending: ReturnType<ReturnType<typeof useUpdateServerModelPreferences>> | undefined;
  await fixture.show(
    <PreferencesEditor
      onSave={(next) => {
        pending = next;
      }}
    />,
  );
  await act(async () => {
    void fixture.click();
    await pending;
  });
  expect(state.persist).not.toHaveBeenCalled();
  window.localStorage.setItem(
    CLIENT_SETTINGS_STORAGE_KEY,
    JSON.stringify({ favorites: [{ provider, model }] }),
  );
  await act(async () => {
    void fixture.click();
  });
  expect(fixture.writes[0]?.patch).toEqual({
    migrateModelPreferences: { favorites: [{ provider, model }] },
    setModelFavorites: [{ provider, model, favorite: true }],
  });
  fixture.writes[0]!.finish();
  await pending;
});
