import { AuthOrchestrationOperateScope, type EditorId } from "@t3tools/contracts";
import { DEFAULT_RESOLVED_KEYBINDINGS } from "@t3tools/shared/keybindings";
import { Cause } from "effect";
import { AsyncResult } from "effect/reactivity";
import { describe, expect, it, vi } from "vite-plus/test";

import { act, fakeTimers, render as renderUi } from "../../../test/render";

const state = vi.hoisted(() => ({
  allowed: false,
  run: vi.fn(),
  setPreferred: vi.fn(),
  listeners: new Set<() => void>(),
}));

vi.mock(import("../../state/session"), async (importOriginal) => {
  const { useSyncExternalStore } = await import("react");
  const readServerScope = (scope: string) =>
    scope === AuthOrchestrationOperateScope && state.allowed;
  return {
    ...(await importOriginal()),
    readServerScope: readServerScope as never,
    useServerScope: ((scope: string) =>
      useSyncExternalStore(
        (listener) => {
          state.listeners.add(listener);
          return () => state.listeners.delete(listener);
        },
        () => readServerScope(scope),
      )) as never,
  };
});
vi.mock(import("../../state/use-atom-command"), async (importOriginal) => ({
  ...(await importOriginal()),
  useAtomCommand: (() => state.run) as never,
}));
vi.mock(import("../../state/environments"), async (importOriginal) => ({
  ...(await importOriginal()),
  useServer: (() => ({ label: "Test host" })) as never,
}));
vi.mock(import("../../editorPreferences"), async (importOriginal) => {
  const actual = await importOriginal();
  return {
    ...actual,
    usePreferredEditor: (available: readonly EditorId[]) => {
      const [preferred, setPreferred] = actual.usePreferredEditor(available);
      const recordPreferred: typeof setPreferred = (editor) => {
        state.setPreferred(editor);
        setPreferred(editor);
      };
      return [preferred, recordPreferred] as const;
    },
  };
});

import { OpenInPicker } from "./OpenInPicker";
import type { FileManagerAction } from "./OpenInPicker.logic";
import {
  registerOpenFavoriteEditorCommand,
  useOpenFavoriteEditorShortcut,
} from "./OpenInPickerShortcut";

const editors: readonly EditorId[] = ["vscode"];

async function setup() {
  state.allowed = false;
  state.run.mockReset().mockResolvedValue(AsyncResult.success(undefined));
  state.setPreferred.mockReset();
  state.listeners.clear();
  window.localStorage.clear();

  await using stack = new AsyncDisposableStack();
  const _platform = vi.spyOn(navigator, "platform", "get").mockReturnValue("Linux");
  stack.use(_platform);
  const _storage = { [Symbol.dispose]: () => window.localStorage.clear() };
  stack.use(_storage);
  // The app registers this command at startup (appInit).
  const _openFavorite = { [Symbol.dispose]: registerOpenFavoriteEditorCommand() };
  stack.use(_openFavorite);
  const screen = stack.use(await renderUi(null));
  async function renderPicker(
    availableEditors: readonly EditorId[] = editors,
    panel = false,
    { openInCwd = "/work/project", fileManagerAction = "open" as FileManagerAction } = {},
  ) {
    await act(async () => {
      for (const listener of state.listeners) listener();
      const node = (
        <OpenInPicker
          keybindings={DEFAULT_RESOLVED_KEYBINDINGS}
          availableEditors={availableEditors}
          openInCwd={openInCwd}
          fileManagerAction={fileManagerAction}
          displayMode={panel ? "panel" : "toolbar"}
          compact={!panel}
        />
      );
      await screen.rerender(node);
    });
  }

  function byLabel(label: string) {
    const element = document.querySelector<HTMLButtonElement>(`[aria-label="${label}"]`);
    expect(element, label).not.toBeNull();
    return element!;
  }

  const primaryButton = () => byLabel("Open file in preferred editor");
  const menuItems = () => [...document.querySelectorAll<HTMLElement>('[role="menuitem"]')];

  async function click(element: HTMLElement) {
    await act(async () => element.click());
  }

  async function pressOpenFavorite(mac = false) {
    const event = new KeyboardEvent("keydown", {
      key: "o",
      ctrlKey: !mac,
      metaKey: mac,
      bubbles: true,
      cancelable: true,
    });
    await act(async () => document.body.dispatchEvent(event));
    return event;
  }

  function FavoriteEditorFallback() {
    useOpenFavoriteEditorShortcut({
      enabled: true,
      keybindings: DEFAULT_RESOLVED_KEYBINDINGS,
      availableEditors: editors,
      openInCwd: "/work/project",
    });
    return null;
  }

  const environment = stack.move();
  return {
    screen,
    renderPicker,
    byLabel,
    primaryButton,
    menuItems,
    click,
    pressOpenFavorite,
    FavoriteEditorFallback,
    [Symbol.asyncDispose]: () => environment.disposeAsync(),
  };
}

describe("host editor access", () => {
  it("uses the current server permission for both the button and a retained shortcut", async () => {
    await using fixture = await setup();
    const { renderPicker, byLabel, primaryButton, click, pressOpenFavorite } = fixture;
    state.allowed = true;
    await renderPicker();
    // Revoke without rerendering to exercise execution-time grant checks.
    state.allowed = false;
    await click(primaryButton());
    // The shortcut is consumed and opens nothing once the grant is gone.
    expect((await pressOpenFavorite()).defaultPrevented).toBe(true);
    expect(state.run).not.toHaveBeenCalled();
    expect(state.setPreferred).not.toHaveBeenCalled();

    await renderPicker();
    expect(primaryButton().disabled).toBe(true);
    expect(byLabel("Choose editor").disabled).toBe(true);
    expect((await pressOpenFavorite()).defaultPrevented).toBe(false);
  });
});

describe("file manager", () => {
  it("waits for the path's type, then shows a file in its folder", async () => {
    await using fixture = await setup();
    const { renderPicker, primaryButton, click, pressOpenFavorite } = fixture;
    state.allowed = true;
    const openInCwd = "/work/project/notes.md";
    await renderPicker(["file-manager"], false, { openInCwd, fileManagerAction: "unavailable" });

    expect(primaryButton().disabled).toBe(true);
    await click(primaryButton());
    expect((await pressOpenFavorite()).defaultPrevented).toBe(false);
    expect(state.run).not.toHaveBeenCalled();

    // A failed open is not announced, so no timer outlives the test.
    state.run.mockResolvedValueOnce(AsyncResult.failure(Cause.fail(new Error("No file manager"))));
    await renderPicker(["file-manager"], false, { openInCwd, fileManagerAction: "reveal" });
    await click(primaryButton());
    expect(state.run.mock.calls).toEqual([
      [
        {
          cwd: openInCwd,
          editor: "file-manager",
          reveal: true,
        },
      ],
    ]);
  });
});

describe("server editor fallback", () => {
  it("uses the current server from the fallback when the picker is not mounted", async () => {
    await using fixture = await setup();
    const { screen, pressOpenFavorite, FavoriteEditorFallback } = fixture;
    state.allowed = true;
    state.run.mockResolvedValueOnce(AsyncResult.failure(Cause.fail(new Error("No editor"))));
    await act(async () => screen.rerender(<FavoriteEditorFallback />));
    expect((await pressOpenFavorite()).defaultPrevented).toBe(true);
    expect(state.run).toHaveBeenCalledExactlyOnceWith({ cwd: "/work/project", editor: "vscode" });
    state.allowed = false;
    expect((await pressOpenFavorite()).defaultPrevented).toBe(false);
    expect(state.run).toHaveBeenCalledTimes(1);
  });

  it("does not invent an editor when none is installed", async () => {
    await using fixture = await setup();
    const { renderPicker, byLabel, primaryButton, menuItems, click, pressOpenFavorite } = fixture;
    state.allowed = true;
    await renderPicker([]);
    expect(primaryButton().disabled).toBe(true);
    expect((await pressOpenFavorite()).defaultPrevented).toBe(false);
    await click(byLabel("Choose editor"));
    await vi.waitFor(() =>
      expect(menuItems().map((item) => item.textContent)).toEqual(["No installed editors found"]),
    );
    expect(menuItems()[0]!.getAttribute("aria-disabled")).toBe("true");
    expect(state.run).not.toHaveBeenCalled();
  });
});

describe("open in editor announcement", () => {
  it("speaks only after the shortcut opened the editor, from the picker or the fallback", async () => {
    await using fixture = await setup();
    const { screen, renderPicker, pressOpenFavorite, FavoriteEditorFallback } = fixture;
    state.allowed = true;
    await renderPicker();
    using _timers = fakeTimers();
    const regions = () => [...document.querySelectorAll('body > [aria-live="polite"]')];
    const spoken = async () => {
      await act(async () => vi.advanceTimersByTime(250));
      return regions()
        .map((region) => region.textContent)
        .join("");
    };
    const refuse = () =>
      state.run.mockResolvedValueOnce(AsyncResult.failure(Cause.fail(new Error("No editor"))));

    refuse();
    await pressOpenFavorite();
    expect(await spoken()).toBe("");
    await pressOpenFavorite();
    expect(await spoken()).toBe("Opened in VS Code");

    for (const region of regions()) region.textContent = "";
    await act(async () => screen.rerender(<FavoriteEditorFallback />));
    refuse();
    await pressOpenFavorite();
    expect(await spoken()).toBe("");
    await pressOpenFavorite();
    expect(await spoken()).toBe("Opened in VS Code");
  });
});
