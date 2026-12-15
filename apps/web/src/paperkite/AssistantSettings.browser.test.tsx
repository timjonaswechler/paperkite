import { previewCoverLetterPrompt } from "@paperkite/core/CoverPrompt";
import { createMemoryHistory } from "@tanstack/react-router";
import { DEFAULT_CLIENT_SETTINGS } from "@t3tools/contracts/settings";
import { WS_METHODS } from "@t3tools/contracts/single-server";
import * as Effect from "effect/Effect";
import { expect, it, vi } from "vite-plus/test";
import { page, userEvent } from "vite-plus/test/browser";
import { answerRpc, installFakeServer, PROJECT_ID } from "../../test/fakeServer";
import { act } from "../../test/render";
import { renderWithNetwork } from "../../test/w02NetworkRender";
import { AppRoot } from "../AppRoot";
import { __setClientSettingsForTests, getClientSettings } from "../hooks/useSettings";
import { getRouter } from "../router";
import stylesheet from "../index.css?inline";

vi.mock(import("../lib/runtime"), async (original) => {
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

async function openSettings(path: string) {
  await using stack = new AsyncDisposableStack();
  await page.viewport(1280, 900);
  const style = document.createElement("style");
  style.textContent = stylesheet;
  document.head.append(style);
  stack.defer(() => style.remove());
  const previous = getClientSettings();
  stack.defer(() => __setClientSettingsForTests(previous));
  __setClientSettingsForTests({
    ...DEFAULT_CLIENT_SETTINGS,
    onboardingCompletedAt: "2026-01-01T00:00:00.000Z",
  });
  const server = stack.use(installFakeServer([]));
  const writes: unknown[] = [];
  stack.use(
    answerRpc(WS_METHODS.serverUpdateSettings, ({ patch }) => {
      writes.push(patch);
      return Effect.succeed({
        ...server.config.settings,
        publicMcpEnabled: patch.publicMcpEnabled ?? server.config.settings.publicMcpEnabled,
      });
    }),
  );
  const router = getRouter(createMemoryHistory({ initialEntries: [path] }));
  await router.load();
  stack.use(await renderWithNetwork(<AppRoot router={router} />, { router: false }));
  const cleanup = stack.move();
  return { router, server, writes, [Symbol.asyncDispose]: () => cleanup.disposeAsync() };
}

it("opens the assistant from old chat links and keeps browser preferences independent of the selected project", async () => {
  await using view = await openSettings("/settings/chat#send-shortcut");
  const assistant = page.getByRole("button", { name: "Assistant", exact: true });
  await expect.element(assistant).toHaveAttribute("aria-current", "page");
  expect(view.router.state.location.pathname).toBe("/settings/threads");
  for (const [name, rows] of [
    [
      "Input and display",
      ["composer-rich-text", "send-shortcut", "side-thread-open-target", "tool-call-visibility"],
    ],
    ["New conversations", ["default-model", "fallback-model", "default-permissions"]],
    [
      "Text generation",
      ["text-generation-model", "thread-title-instructions", "response-streaming"],
    ],
  ] as const) {
    const heading = page.getByRole("heading", { level: 2, name, exact: true });
    await expect.element(heading).toBeVisible();
    const section = heading.element().closest("section");
    if (name === "Text generation") {
      const advanced = page.getByRole("button", { name: "Advanced", exact: true });
      await expect.element(advanced).toHaveAttribute("aria-expanded", "false");
      expect(section?.querySelector("#thread-title-instructions")).toBeNull();
      await advanced.click();
    }
    for (const id of rows) {
      await vi.waitFor(() => expect(section?.querySelector(`#${id}`), id).toBeVisible());
    }
  }
  expect(document.getElementById("usage-limits")).toBeNull();
  for (const name of ["Chat", "Threads", "This device"]) {
    await expect.element(page.getByRole("button", { name, exact: true })).not.toBeInTheDocument();
  }
  await expect.element(page.getByLabelText("Add project base directory")).not.toBeInTheDocument();
  await expect.element(page.getByText("Fallback model", { exact: true })).toBeVisible();
  await act(() =>
    view.router.navigate({ to: "/settings/threads", search: { project: PROJECT_ID } }),
  );
  await expect.element(page.getByText("Fallback model", { exact: true })).not.toBeInTheDocument();
  const richText = page.getByRole("switch", { name: "Rich text composer" });
  await expect.element(richText).toBeChecked();
  await richText.click();
  await expect.element(richText).not.toBeChecked();
  expect(getClientSettings().composerRichTextEnabled).toBe(false);
  expect(view.writes).toEqual([]);
  await act(() =>
    view.router.navigate({
      to: "/settings/threads",
      search: { project: undefined },
      hash: "add-project-starts-in",
    }),
  );
  await expect
    .element(page.getByLabelText("Add project base directory"))
    .toHaveValue("~/applications/");
  expect(view.router.state.location.pathname).toBe("/settings/projects");
});

it("redirects the old device page to the server MCP control without changing access on navigation", async () => {
  await using view = await openSettings("/settings/connections");
  await expect
    .element(page.getByRole("heading", { name: "External apps", exact: true }))
    .toBeVisible();
  expect(view.router.state.location.pathname).toBe("/settings/maintenance");
  const mcp = page.getByRole("switch", { name: "Use Paperkite in another app (MCP)" });
  await expect.element(mcp).toBeChecked();
  expect(view.writes).toEqual([]);
  await mcp.click();
  await vi.waitFor(() => expect(view.writes).toEqual([{ publicMcpEnabled: false }]));
});

it("opens the native title editor from a legacy prompt bookmark without showing a second prompt", async () => {
  await using view = await openSettings("/settings/prompts#prompt-title");
  const field = page.getByRole("textbox", { name: "Thread title instructions" });
  await expect.element(field).toBeVisible();
  expect(view.router.state.location.pathname).toBe("/settings/threads");
  await expect
    .element(page.getByRole("button", { name: "Built-in prompt" }))
    .not.toBeInTheDocument();
  await field.fill("Keep titles short");
  expect(view.writes).toEqual([]);
  await userEvent.keyboard("{Tab}");
  await vi.waitFor(() =>
    expect(view.writes).toEqual([{ threadTitleInstructions: "Keep titles short" }]),
  );
});

it("redirects the former import prompt and keeps the document lists under separate headings", async () => {
  await using view = await openSettings("/settings/prompts#prompt-import");
  await expect
    .element(page.getByRole("heading", { name: "For both document types", exact: true }))
    .toBeVisible();
  expect(view.router.state.location.pathname).toBe("/settings/document-templates");
  for (const name of ["CV", "Cover letter"]) {
    const section = page.getByRole("heading", { name, exact: true }).element().closest("section");
    expect(section?.querySelector('[role="group"]')?.getAttribute("aria-label")).toBe(name);
    expect(section?.querySelector('input[type="file"]')).not.toBeNull();
  }
  await expect
    .element(page.getByRole("button", { name: "Prompts", exact: true }))
    .not.toBeInTheDocument();
  await expect
    .element(page.getByRole("searchbox", { name: "Search prompts" }))
    .not.toBeInTheDocument();
  expect(view.writes).toEqual([]);
});

it("gates the inline cover prompt on automation, including bookmarks and keyboard search", async () => {
  await using view = await openSettings("/settings/general");
  let enabled = false;
  const originalFetch = view.server.fetch;
  let instructions = "Use $& and short sentences.";
  const actions: string[] = [];
  using _fetch = vi.spyOn(view.server, "fetch").mockImplementation(async (input, init) => {
    const url = new URL(input instanceof Request ? input.url : String(input), window.location.href);
    if (url.pathname !== "/api/paperkite/documents") return originalFetch(input, init);
    const req = await new Request(input, init).json();
    actions.push(req.action);
    if (req.action === "imports")
      return Response.json({ type: "imports", templates: [], items: [] });
    if (req.action === "saveAnalysisSettings") {
      expect(req.purpose).toBe("cover");
      enabled = req.settings.enabled;
      instructions = req.settings.instructions;
    }
    return Response.json({
      type: "settings",
      settings:
        req.purpose === "cover"
          ? { revision: 1, enabled, selection: null, instructions }
          : { revision: 1, enabled: true, selection: { instanceId: "provider", model: "example" } },
    });
  });
  await act(() => view.router.navigate({ to: "/settings/prompts", hash: "prompt-cover" }));
  const toggle = page.getByRole("switch", { name: "Draft automatically for new applications" });
  const advanced = page.getByRole("button", { name: "Advanced", exact: true });
  await expect.element(toggle).not.toBeChecked();
  await expect.element(advanced).not.toBeInTheDocument();
  const search = page.getByRole("combobox", { name: "Search settings" });
  await search.fill("Prompt preview");
  await userEvent.keyboard("{Enter}");
  await vi.waitFor(() => expect(view.router.state.location.hash).toBe(""));
  await expect.element(advanced).not.toBeInTheDocument();
  expect(actions.every((action) => action === "analysisSettings" || action === "imports")).toBe(
    true,
  );
  await toggle.click();
  await expect.element(advanced).toHaveAttribute("aria-expanded", "false");
  await search.fill("Prompt preview");
  await userEvent.keyboard("{Enter}");
  const input = page.getByRole("textbox", { name: "Cover letter instructions" });
  await expect.element(input).toHaveValue(instructions);
  await page.getByRole("button", { name: "Show prompt", exact: true }).click();
  const preview = page.getByRole("region", { name: "Prompt preview" });
  const draft = "Keep $& and {{company}} literal. <b>Example</b> " + "x".repeat(150);
  await input.fill(draft);
  const prompt = previewCoverLetterPrompt(draft);
  await vi.waitFor(() =>
    expect(preview.element().textContent).toBe(
      [prompt.rules, prompt.user, JSON.stringify(prompt.data, null, 2)].join("\n\n"),
    ),
  );
  expect(preview.element().querySelector("b,textarea,[contenteditable]")).toBeNull();
  expect(page.getByText("{{company}}", { exact: true }).elements()).toHaveLength(1);
  expect(instructions).toBe("Use $& and short sentences.");
  using copy = vi.spyOn(navigator.clipboard, "writeText").mockResolvedValue(undefined);
  await page.getByRole("button", { name: "Copy original prompt" }).click();
  await vi.waitFor(() => expect(copy).toHaveBeenCalledWith(prompt.text));
  await page.viewport(375, 812);
  const block = preview.element().querySelector("pre")!;
  expect(block.scrollWidth).toBeLessThanOrEqual(block.clientWidth);
  expect(block.scrollHeight).toBeLessThanOrEqual(block.clientHeight);
  expect(actions.filter((a) => a === "saveAnalysisSettings")).toHaveLength(1);
  expect(view.writes).toEqual([]);
});
