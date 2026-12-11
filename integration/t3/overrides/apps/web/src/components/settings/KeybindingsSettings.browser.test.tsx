import { WS_METHODS } from "@t3tools/contracts/single-server";
import * as Effect from "effect/Effect";
import type { ReactNode } from "react";
import "~/index.css";
import { describe, expect, it, vi } from "vite-plus/test";
import { page, userEvent, type Locator } from "vite-plus/test/browser";

import { answerRpc, installFakeServer } from "../../../test/fakeServer";
import { act } from "../../../test/render";
import { renderProduct, setProductConnected } from "../../../test/productComponent";
import { compileResolvedKeybindingsConfig } from "@t3tools/shared/keybindings";
import { SettingsScopeProvider } from "./SettingsScopeContext";

vi.mock("~/lib/runtime", async (original) => {
  const actual = await original<typeof import("~/lib/runtime")>();
  const { FetchHttpClient } = await import("effect/http");
  const Layer = await import("effect/Layer");
  return {
    ...actual,
    layer: Layer.merge(
      actual.layer,
      Layer.succeed(FetchHttpClient.Fetch, (input, init) => globalThis.fetch(input, init)),
    ),
  };
});
vi.mock("@t3tools/client-runtime/single-server/session", async (original) => {
  const actual = await original<typeof import("@t3tools/client-runtime/single-server/session")>();
  const { fakeSessionFactory } = await import("../../../test/fakeServer");
  const Layer = await import("effect/Layer");
  return {
    ...actual,
    sessionLayer: () => Layer.succeed(actual.RpcSessionFactory, fakeSessionFactory),
  };
});

const catalogComputations = vi.hoisted(() => ({ rows: 0 }));
vi.mock(import("./KeybindingsSettings.logic"), async (original) => {
  const actual = await original();
  return {
    ...actual,
    buildKeybindingRowStructure: (
      ...args: Parameters<typeof actual.buildKeybindingRowStructure>
    ) => {
      catalogComputations.rows += 1;
      return actual.buildKeybindingRowStructure(...args);
    },
  };
});

async function render(ui: ReactNode) {
  catalogComputations.rows = 0;
  await using stack = new AsyncDisposableStack();
  const keybindings = compileResolvedKeybindingsConfig([
    { command: "composer.sendBackground", key: "mod+alt+enter", when: "false" },
  ]);
  stack.use(installFakeServer([], { providers: [], keybindings }));
  const mutate = vi.fn(() => Effect.succeed({ keybindings, issues: [] }));
  stack.use(answerRpc(WS_METHODS.serverUpsertKeybinding, mutate));
  const screen = stack.use(
    await renderProduct(
      <SettingsScopeProvider search={{}} onChange={() => {}}>
        {ui}
      </SettingsScopeProvider>,
    ),
  );
  const resources = stack.move();
  return Object.assign({}, screen, {
    mutate,
    [Symbol.asyncDispose]: () => resources.disposeAsync(),
  });
}

import { Dialog, DialogPopup, DialogTitle } from "../ui/dialog";
import { KeybindingsSettingsPanel } from "./KeybindingsSettings";

async function activate(locator: Locator, _action: "click" | "focus") {
  await expect.element(locator).toBeVisible();
  await locator.click();
}

const existingField = page.getByRole("textbox", { name: "Keybinding for Sidebar: Toggle" });
const existingPill = page.getByRole("button", { name: /^Edit shortcut for Sidebar: Toggle:/ });
const newField = page.getByRole("textbox", { name: "Keybinding for new keybinding" });

describe("Esc in a shortcut recorder", () => {
  it.each<{
    name: string;
    field: Locator;
    open: () => Promise<void>;
    expectReset: () => Promise<void>;
  }>([
    {
      name: "existing binding",
      field: existingField,
      open: () => activate(existingPill, "click"),
      expectReset: async () => {
        await expect.element(existingField).not.toBeInTheDocument();
        await expect.element(existingPill).toHaveFocus();
        await expect.element(page.getByRole("button", { name: "Save" })).not.toBeInTheDocument();
      },
    },
    {
      name: "new binding",
      field: newField,
      open: async () => {
        await activate(page.getByRole("button", { name: "Add keybinding" }), "click");
        await expect
          .element(page.getByRole("dialog", { name: "Command", exact: true }))
          .toBeVisible();
        await userEvent.keyboard("{Escape}");
        await expect
          .element(page.getByRole("dialog", { name: "Command", exact: true }))
          .not.toBeInTheDocument();
        await activate(newField, "focus");
      },
      expectReset: async () => {
        await expect.element(newField).toHaveValue("");
        await expect.element(newField).toHaveAttribute("placeholder", "Unassigned");
      },
    },
  ])("leaves the $name field without closing Settings", async ({ field, open, expectReset }) => {
    const onOpenChange = vi.fn();
    await using _screen = await render(
      <Dialog open onOpenChange={onOpenChange}>
        <DialogPopup>
          <DialogTitle>Settings</DialogTitle>
          <KeybindingsSettingsPanel />
        </DialogPopup>
      </Dialog>,
    );

    await open();
    await userEvent.keyboard("{Control>}k{/Control}");
    await expect.element(field).not.toHaveValue("");
    await userEvent.tab();
    await activate(field, "focus");
    await expect.element(field).toHaveAttribute("placeholder", "Press shortcut");

    await userEvent.keyboard("{Escape}");

    expect(onOpenChange).not.toHaveBeenCalled();
    expect(document.activeElement?.matches("[data-keybinding-capture]")).toBe(false);
    await expectReset();

    await userEvent.keyboard("{Escape}");
    expect(onOpenChange).toHaveBeenCalledWith(false, expect.anything());
  });
});

it("unassigns a default shortcut and restores its condition when one is assigned again", async () => {
  await using screen = await render(<KeybindingsSettingsPanel />);
  const { mutate } = screen;

  await screen.getByRole("button", { name: "Actions for Sidebar: Toggle" }).click();
  await screen.getByRole("menuitem", { name: "Unassign" }).click();
  await vi.waitFor(() =>
    expect(mutate).toHaveBeenLastCalledWith({
      command: "sidebar.toggle",
      key: "mod+b",
      when: "false",
      replace: { command: "sidebar.toggle", key: "mod+b" },
    }),
  );

  const unassigned = screen.getByRole("button", {
    name: "Edit shortcut for Composer: Start in Background: Unassigned",
  });
  const save = screen.getByRole("button", { name: "Save" });
  await unassigned.click();
  await userEvent.keyboard("{Control>}{Alt>}j{/Alt}{/Control}");
  await expect.element(save).toBeVisible();
  await userEvent.keyboard("{Escape}");
  await expect.element(save).not.toBeInTheDocument();

  await unassigned.click();
  await userEvent.keyboard("{Control>}{Alt>}j{/Alt}{/Control}");
  await save.click();
  await vi.waitFor(() =>
    expect(mutate).toHaveBeenLastCalledWith(
      expect.objectContaining({
        command: "composer.sendBackground",
        when: "composerFocus && draftThreadRoute",
        replace: { command: "composer.sendBackground", key: "mod+alt+enter", when: "false" },
      }),
    ),
  );
});

it("Esc in the keybindings search clears the query without closing Settings", async () => {
  const onOpenChange = vi.fn();
  await using _screen = await render(
    <Dialog open onOpenChange={onOpenChange}>
      <DialogPopup>
        <DialogTitle>Settings</DialogTitle>
        <KeybindingsSettingsPanel />
      </DialogPopup>
    </Dialog>,
  );
  const search = page.getByRole("searchbox", { name: "Search keybindings" });
  await search.fill("sidebar");
  for (const composition of [
    { key: "Escape", isComposing: true, keyCode: 27 },
    { key: "Escape", isComposing: false, keyCode: 229 },
  ]) {
    const keydown = new KeyboardEvent("keydown", {
      ...composition,
      bubbles: true,
      cancelable: true,
    });
    await act(() => {
      // Safari ends the composition just before the Escape keydown.
      if (!composition.isComposing)
        search.element().dispatchEvent(new CompositionEvent("compositionend", { bubbles: true }));
      search.element().dispatchEvent(keydown);
    });
    expect(keydown.defaultPrevented).toBe(false);
    await expect.element(search).toHaveValue("sidebar");
    await expect.element(search).toHaveFocus();
  }
  expect(search.element().getAttribute("type")).toBe("text");

  await userEvent.keyboard("{Escape}");

  await expect.element(search).toHaveValue("");
  expect(onOpenChange).not.toHaveBeenCalled();
});

it("re-enables Save when a When editor closes on an expression it could not parse", async () => {
  await using screen = await render(<KeybindingsSettingsPanel />);
  const whenTrigger = screen.getByRole("button", { name: "Edit when clause for Terminal: Toggle" });
  const expression = screen.getByRole("textbox", { name: "When expression" });

  await whenTrigger.click();
  await userEvent.fill(expression, "terminalFocus");
  await expect.element(screen.getByRole("button", { name: "Save" })).toBeEnabled();
  await userEvent.fill(expression, "terminalFocus &&");
  await expect.element(screen.getByRole("button", { name: "Save" })).toBeDisabled();

  await userEvent.keyboard("{Escape}");
  await whenTrigger.click();

  await expect.element(expression).toHaveValue("terminalFocus");
  await expect.element(screen.getByRole("button", { name: "Save" })).toBeEnabled();
});

it("keeps shortcut writes inert while the real server connection is disconnected", async () => {
  await using screen = await render(<KeybindingsSettingsPanel />);
  await existingPill.click();
  await userEvent.keyboard("{Control>}k{/Control}");
  const save = screen.getByRole("button", { name: "Save" });
  await expect.element(save).toBeEnabled();
  await setProductConnected(false);
  await expect.element(screen.getByRole("button", { name: "Add keybinding" })).toBeDisabled();
  expect(save.element().closest("[inert]")).not.toBeNull();
  await userEvent.keyboard("{Enter}");
  expect(screen.mutate).not.toHaveBeenCalled();
  await setProductConnected(true);
  await expect.element(screen.getByRole("button", { name: "Add keybinding" })).toBeEnabled();
  await save.click();
  await vi.waitFor(() => expect(screen.mutate).toHaveBeenCalledTimes(1));
});

it("filters actions and allows additional shortcuts for assigned commands", async () => {
  await using screen = await render(<KeybindingsSettingsPanel />);
  // This fixture-specific row proves the initial server catalog has arrived.
  await expect
    .element(
      screen.getByRole("button", {
        name: "Edit shortcut for Composer: Start in Background: Unassigned",
      }),
    )
    .toBeVisible();
  const catalogBeforeOpening = catalogComputations.rows;
  expect(catalogBeforeOpening).toBeGreaterThan(0);
  await screen.getByRole("button", { name: "Add keybinding" }).click();
  const dialog = page.getByRole("dialog", { name: "Command", exact: true });
  const search = dialog.getByRole("combobox", { name: "Search", exact: true });
  await expect.element(search).toHaveFocus();
  // Opening a draft changes panel state, not shortcut/condition inputs. GT labels stay live.
  expect(catalogComputations.rows).toBe(catalogBeforeOpening);
  await search.fill("sidebar.toggle");
  const assigned = page.getByRole("option", { name: /Sidebar: Toggle/ });
  await expect.element(assigned).not.toHaveAttribute("aria-disabled", "true");
  await expect.element(assigned.element().querySelector("kbd")!).toBeVisible();
  await vi.waitFor(() => expect(page.getByRole("option").elements()).toHaveLength(1));
  await assigned.click();
  const command = screen.getByRole("combobox", { name: "Command", exact: true });
  await expect.element(command).toHaveTextContent("Sidebar: Toggle");
  await command.click();
  await search.fill("Opposite Queue");
  await expect
    .element(page.getByRole("option", { name: /Composer: Opposite Queue or Steer Action/ }))
    .toBeVisible();
  await vi.waitFor(() => expect(page.getByRole("option").elements()).toHaveLength(1));
  await search.fill("no-such-action");
  await expect.element(page.getByText("No results found.")).toBeVisible();
  await search.fill("composer.cycleHost");
  await expect.element(page.getByText("No results found.")).toBeVisible();
  await search.fill("composer.increaseEffort");
  const available = page.getByRole("option", { name: "Composer: Increase Effort" });
  await expect.element(available).not.toHaveAttribute("aria-disabled", "true");
  await available.click();
  await expect
    .element(screen.getByRole("combobox", { name: "Command", exact: true }))
    .toHaveTextContent("Composer: Increase Effort");
});
