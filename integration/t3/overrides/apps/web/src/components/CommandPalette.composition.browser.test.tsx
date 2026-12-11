import { expect, it, vi } from "vite-plus/test";
import { page, userEvent } from "vite-plus/test/browser";
import { WS_METHODS } from "@t3tools/contracts/single-server";
import * as Effect from "effect/Effect";
import { answerRpc, installFakeServer } from "../../test/fakeServer";
import { act } from "../../test/render";
import { renderProduct as render, setProductConnected } from "../../test/productComponent";
import { CommandPalette } from "./CommandPalette";
import { openCommandPalette } from "../commandPaletteBus";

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
  const { fakeSessionFactory } = await import("../../test/fakeServer");
  const Layer = await import("effect/Layer");
  return {
    ...actual,
    sessionLayer: () => Layer.succeed(actual.RpcSessionFactory, fakeSessionFactory),
  };
});
vi.mock("../hooks/useTheme", () => ({
  useRenderedAppearance: () => "light",
  useTheme: () => ({ theme: "t3-chat", resolvedTheme: "light", appearanceMode: "light" }),
}));
vi.mock("../hooks/useCustomThemes", () => ({ useCustomThemes: () => [] }));
vi.mock("../hooks/useEnvironmentTheme", () => ({ useEnvironmentThemeDefinitions: () => [] }));
vi.mock("../hooks/useScratchProject", () => ({
  useScratchProject: () => ({
    scratchWorkspaceRootFor: () => "/workspace/scratch",
    startScratchThread: async () => undefined,
  }),
}));
vi.mock("../hooks/useHandleNewThread", () => ({
  useHandleNewThread: () => ({
    activeDraftThread: null,
    activeThread: null,
    defaultProjectRef: null,
    handleNewThread: async () => undefined,
  }),
  useNewThreadHandler: () => async () => undefined,
}));

vi.mock("./settings/useAvailableSettingsSearchItems", () => ({
  useAvailableSettingsSearchItems: () => [],
}));

function setup(git = false) {
  const server = installFakeServer([], { providers: [] });
  server.config = {
    ...server.config,
    environment: {
      ...server.config.environment,
      capabilities: { ...server.config.environment.capabilities, git },
    },
    settings: { ...server.config.settings, addProjectBaseDirectory: "/workspace/" },
  };
  return server;
}

it.each([false, true])(
  "only offers folders even with a legacy Git capability of %s",
  async (git) => {
    await using _server = setup(git);
    await using _screen = await render(<CommandPalette>{null}</CommandPalette>);
    await act(() => openCommandPalette({ open: "add-project" }));
    await expect.element(page.getByText("Local folder", { exact: true })).toBeVisible();
    await expect.element(page.getByText("Git URL", { exact: true })).not.toBeInTheDocument();
    await expect.element(page.getByText("New project", { exact: true })).not.toBeInTheDocument();
    await expect
      .element(page.getByText("GitHub repository", { exact: true }))
      .not.toBeInTheDocument();
  },
);

// The real palette and Base UI input must agree that confirming composition is typing.
it.each([
  { isComposing: true, keyCode: 13 },
  { isComposing: false, keyCode: 229 },
])("keeps Enter in the input during composition: %j", async (composition) => {
  await using _server = setup();
  const mutations: unknown[] = [];
  using _browse = answerRpc(WS_METHODS.filesystemBrowse, () =>
    Effect.succeed({ parentPath: "/workspace", entries: [] }),
  );
  using _create = answerRpc(WS_METHODS.projectsMutate, (input) => {
    mutations.push(input);
    return Effect.succeed({
      id: input.projectId,
      title: "計画",
      workspaceRoot: "/workspace/計画",
      repositoryIdentity: null,
      defaultModelSelection: null,
      scripts: [],
      deletedAt: null,
      createdAt: "2026-03-17T19:12:28.000Z",
      updatedAt: "2026-03-17T19:12:28.000Z",
    });
  });
  await using _screen = await render(<CommandPalette>{null}</CommandPalette>);
  await act(() => openCommandPalette({ open: "add-project" }));
  await page.getByText("Local folder", { exact: true }).click();
  const input = () => page.getByRole("combobox");
  const value = "/workspace/計画";
  await input().fill(value);
  const event = new KeyboardEvent("keydown", {
    key: "Enter",
    bubbles: true,
    cancelable: true,
    ...composition,
  });
  await act(() => input().element().dispatchEvent(event));
  expect(event.defaultPrevented).toBe(false);
  await expect.element(input()).toHaveValue(value);
  expect(mutations).toEqual([]);
  await userEvent.keyboard("{Enter}");
  await expect.element(page.getByRole("combobox")).not.toBeInTheDocument();
  expect(mutations).toEqual([
    expect.objectContaining({ type: "project.create", workspaceRoot: value }),
  ]);
});

it.each([
  { step: "folder", source: "Local folder", keys: "", description: /^(?!.*(Ctrl|⌘)).*Add.*Enter/ },
  {
    step: "highlighted folder",
    source: "Local folder",
    keys: "{ArrowDown}",
    description: /Add.*(Ctrl|⌘) Enter/,
  },
  {
    step: "disconnected folder",
    source: "Local folder",
    keys: "",
    disconnected: true,
    description: "This connection cannot add projects.",
  },
])(
  "tells screen readers how to submit the $step step",
  async ({ source, keys, disconnected, description }) => {
    await using _server = setup();
    using _browse = answerRpc(WS_METHODS.filesystemBrowse, () =>
      Effect.succeed({ parentPath: "/workspace", entries: [] }),
    );
    await using _screen = await render(<CommandPalette>{null}</CommandPalette>);
    await act(() => openCommandPalette({ open: "add-project" }));
    if (disconnected) {
      await setProductConnected(false);
      await userEvent.keyboard("{Enter}");
      await expect.element(page.getByRole("combobox")).toHaveAttribute("placeholder", "Search...");
      expect(_server.unansweredRequests).not.toContain(WS_METHODS.projectsMutate);
      return;
    }
    await page.getByText(source, { exact: true }).click();
    if (keys) await userEvent.keyboard(keys);
    await expect.element(page.getByRole("combobox")).toHaveAccessibleDescription(description);
  },
);

it("keeps the caret in place when an edit briefly makes the folder path not a path", async () => {
  await using _server = setup();
  using _browse = answerRpc(WS_METHODS.filesystemBrowse, () =>
    Effect.succeed({ parentPath: "/workspace", entries: [] }),
  );
  await using _screen = await render(<CommandPalette>{null}</CommandPalette>);
  await act(() => openCommandPalette({ open: "add-project" }));
  await page.getByText("Local folder", { exact: true }).click();
  const input = () => page.getByRole("combobox");
  await input().fill("/workspace/project");
  await userEvent.keyboard("{Home}{ArrowRight}{Backspace}");
  await expect.element(input()).toHaveValue("workspace/project");
  await userEvent.keyboard("/");
  await expect.element(input()).toHaveValue("/workspace/project");
  await userEvent.keyboard("w");
  await expect.element(input()).toHaveValue("/wworkspace/project");
});
