import { describe, expect, it, vi } from "vite-plus/test";

import { act, render, type Screen } from "../../test/render";
import * as Schema from "effect/Schema";
import { SavedViewsMenu, type SavedView, type SavedViewsKind } from "./SavedViewsMenu";

const ViewPreferences = Schema.Struct({
  involvement: Schema.String,
  state: Schema.String,
  q: Schema.optional(Schema.String),
  draft: Schema.optional(Schema.String),
  sort: Schema.optional(Schema.String),
  checks: Schema.optional(Schema.String),
});
type ViewPreferences = typeof ViewPreferences.Type;
const SAVED_VIEWS_KEY = "test:saved-filter-views";
const SAVED_VIEWS: SavedViewsKind<ViewPreferences, ViewPreferences, unknown> = {
  storageKey: SAVED_VIEWS_KEY,
  schema: Schema.Array(
    Schema.Struct({ id: Schema.String, name: Schema.String, preferences: ViewPreferences }),
  ),
  empty: [],
  placeholder: "View name",
  suggestedName: () => "Review queue",
  normalize: (preferences) => preferences,
  matches: (view, preferences) =>
    (["involvement", "state", "q", "draft", "sort", "checks"] as const).every(
      (key) => view.preferences[key] === preferences[key],
    ),
};

const { toastAdd } = vi.hoisted(() => ({ toastAdd: vi.fn() }));
vi.mock("./ui/toast", () => ({ toastManager: { add: toastAdd } }));

const reviewing = {
  involvement: "reviewing",
  state: "open",
  q: "bug",
  draft: "hide",
  sort: "updated",
} as const satisfies ViewPreferences;

function setup() {
  localStorage.clear();
  const onApply = vi.fn();
  toastAdd.mockClear();
  return {
    onApply,
    menu: (preferences: ViewPreferences = reviewing) => (
      <SavedViewsMenu kind={SAVED_VIEWS} preferences={preferences} onApply={onApply} />
    ),
    [Symbol.dispose]() {
      localStorage.clear();
      vi.restoreAllMocks();
    },
  };
}

async function openMenu(screen: Screen) {
  await act(() =>
    screen.container.querySelector<HTMLButtonElement>('[aria-label="Saved views"]')!.click(),
  );
}

async function choose(label: string) {
  const item = [...document.querySelectorAll<HTMLElement>('[role="menuitem"]')].find(
    (element) => element.textContent === label,
  );
  expect(item, label).toBeDefined();
  await act(() => item!.click());
}

async function nameView(name: string) {
  const input = document.querySelector<HTMLInputElement>("input")!;
  await act(() => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, name);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
}

async function submit() {
  await act(() =>
    document
      .querySelector("form")!
      .dispatchEvent(new Event("submit", { bubbles: true, cancelable: true })),
  );
}

function storedViews(): ReadonlyArray<SavedView<ViewPreferences>> {
  return JSON.parse(localStorage.getItem(SAVED_VIEWS_KEY) ?? "[]");
}

describe("SavedViewsMenu", () => {
  it("saves a named filter setup and restores it after remounting", async () => {
    using fixture = setup();
    const { menu } = fixture;
    await using first = await render(menu());
    await openMenu(first);
    await choose("Save current view…");
    expect(document.querySelector("input")?.value).toBe("Review queue");
    await submit();
    expect(storedViews()).toEqual([
      { id: expect.any(String), name: "Review queue", preferences: reviewing },
    ]);

    await first.unmount();
    const merged = { involvement: "all", state: "merged", checks: "failing" } as const;
    await using screen = await render(menu(merged));
    await openMenu(screen);
    await choose("Review queue");
    expect(fixture.onApply).toHaveBeenCalledExactlyOnceWith(reviewing);
  });

  it("updates, renames, and deletes a view without affecting another saved view", async () => {
    using fixture = setup();
    const { menu } = fixture;
    localStorage.setItem(
      SAVED_VIEWS_KEY,
      JSON.stringify([
        { id: "reviewing", name: "Review queue", preferences: reviewing },
        {
          id: "authored",
          name: "My files",
          preferences: { involvement: "authored", state: "open" },
        },
      ]),
    );
    await using screen = await render(menu());
    await openMenu(screen);
    await choose("Review queue");
    await screen.rerender(menu({ ...reviewing, checks: "passing" }));
    await openMenu(screen);
    await choose("Update saved view");
    expect(storedViews()[0]?.preferences.checks).toBe("passing");
    await openMenu(screen);
    await choose("Rename view…");
    await nameView("My files");
    expect(document.body.textContent).toContain("A view with this name already exists.");
    await nameView("  Ready to review  ");
    await submit();
    expect(storedViews()[0]?.name).toBe("Ready to review");
    await openMenu(screen);
    await choose("Delete view");
    expect(storedViews().map((view) => view.id)).toEqual(["authored"]);
  });

  it("keeps an inferred view as the update target when edits match another view", async () => {
    using fixture = setup();
    const { menu } = fixture;
    const other = {
      id: "other",
      name: "Other queue",
      preferences: { ...reviewing, checks: "passing" },
    } as const;
    localStorage.setItem(
      SAVED_VIEWS_KEY,
      JSON.stringify([{ id: "reviewing", name: "Review queue", preferences: reviewing }, other]),
    );
    await using screen = await render(menu());
    await screen.rerender(menu(other.preferences));
    expect(screen.container.textContent).toContain("Review queue*");
    await openMenu(screen);
    await choose("Update saved view");
    expect(storedViews()).toEqual([
      { id: "reviewing", name: "Review queue", preferences: other.preferences },
      other,
    ]);
    await openMenu(screen);
    await choose("Other queue");
    expect(screen.container.textContent).toContain("Other queue");
  });
});
