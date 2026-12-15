import { createMemoryHistory } from "@tanstack/react-router";
import { DEFAULT_CLIENT_SETTINGS } from "@t3tools/contracts/settings";
import { WS_METHODS } from "@t3tools/contracts/single-server";
import * as Effect from "effect/Effect";
import { expect, it, vi } from "vite-plus/test";
import { page } from "vite-plus/test/browser";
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
    ["Advanced", ["text-generation-model", "thread-title-instructions", "response-streaming"]],
  ] as const) {
    const heading = page.getByRole("heading", { level: 2, name, exact: true });
    await expect.element(heading).toBeVisible();
    const section = heading.element().closest("section");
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

it("wraps the full title prompt as plain text and switches variants without saving drafts", async () => {
  await using view = await openSettings("/settings/threads#thread-title-instructions");
  const prompt = "Editorial rules:\n" + "- Keep the title short.\n".repeat(20) + "x".repeat(160);
  const originalFetch = view.server.fetch;
  const requests: string[] = [];
  using _fetch = vi.spyOn(view.server, "fetch").mockImplementation((input, init) => {
    const url = new URL(input instanceof Request ? input.url : String(input), window.location.href);
    if (url.pathname !== "/api/paperkite/prompts/thread-title") return originalFetch(input, init);
    requests.push(url.search);
    return Promise.resolve(
      Response.json({
        initial: { standard: prompt, custom: "Initial {{instructions}}" },
        regenerate: { standard: "Regenerate", custom: "Regenerate {{instructions}}" },
        fork: { standard: "Fork", custom: "Fork {{instructions}}" },
        regenerateFork: { standard: "Regenerate fork", custom: "Regenerate fork {{instructions}}" },
      }),
    );
  });
  const button = page.getByRole("button", { name: "Built-in prompt" });
  await expect.element(button, { timeout: 3000 }).toBeVisible();
  expect(requests).toEqual([]);
  await button.click({ timeout: 3000 });
  const preview = page.getByRole("region", { name: "Built-in prompt" });
  await expect.element(preview).toBeVisible();
  const text = preview.element();
  expect(text.textContent).toBe(prompt);
  expect(text.querySelector("textarea, input, [contenteditable]")).toBeNull();
  expect(text.clientHeight).toBeGreaterThan(256);
  expect(text.scrollHeight).toBeLessThanOrEqual(text.clientHeight);
  expect(text.scrollWidth).toBeLessThanOrEqual(text.clientWidth);
  await page.getByRole("combobox", { name: "Title prompt variant" }).click({ timeout: 3000 });
  await page
    .getByRole("option", { name: "Regenerate title", exact: true })
    .click({ timeout: 3000 });
  await vi.waitFor(() => expect(preview.element().textContent).toBe("Regenerate"));
  const instructions = page.getByRole("textbox", { name: "Thread title instructions" });
  await instructions.fill("Private draft", { timeout: 3000 });
  await expect.element(preview).toHaveTextContent("Regenerate {{instructions}}");
  await instructions.fill("", { timeout: 3000 });
  await vi.waitFor(() => expect(preview.element().textContent).toBe("Regenerate"));
  expect(requests).toEqual([""]);
  expect(view.writes).toEqual([]);
});
