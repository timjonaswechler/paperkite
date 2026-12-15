import {
  jobPostingPrompt,
  previewChatPrompt,
  previewImportPrompt,
} from "@paperkite/core/ApplicationPrompts";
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

it("opens the selected prompt from settings search even after closing it or filtering locally", async () => {
  await using view = await openSettings("/settings/prompts#prompt-job");
  const task = page.getByRole("button", { name: /Analyze a job posting/ });
  await expect.element(task).toHaveAttribute("aria-expanded", "true");
  await page.getByRole("button", { name: "Show", exact: true }).click();
  const original = page.getByRole("region", { name: "Original prompt" });
  await vi.waitFor(() =>
    expect(original.element().textContent).toBe(jobPostingPrompt(JSON.stringify("{{posting}}"))),
  );
  expect(original.element().querySelector("input,textarea,[contenteditable]")).toBeNull();
  const global = page.getByRole("combobox", { name: "Search settings" });
  await task.click();
  await expect.element(task).toHaveAttribute("aria-expanded", "false");
  await global.fill("Analyze a job posting");
  await userEvent.keyboard("{Enter}");
  await expect.element(task).toHaveAttribute("aria-expanded", "true");
  const local = page.getByRole("searchbox", { name: "Search prompts" });
  await local.fill("untrusted page data");
  await expect.element(task).toBeVisible();
  await local.fill("background");
  await expect.element(task).not.toBeInTheDocument();
  await global.fill("Application context in chat");
  await userEvent.keyboard("{Enter}");
  await expect.element(local).toHaveValue("");
  await expect
    .element(page.getByRole("button", { name: /Application context in chat/ }))
    .toHaveAttribute("aria-expanded", "true");
  await page.viewport(375, 812);
  await page.getByRole("button", { name: "Show", exact: true }).click();
  await vi.waitFor(() => expect(original.element().textContent).toBe(previewChatPrompt()));
  expect(original.element().scrollWidth).toBeLessThanOrEqual(original.element().clientWidth);
  expect(view.writes).toEqual([]);
});

it("reads the current import variant and lets users edit cover instructions without starting automation", async () => {
  await using view = await openSettings("/settings/general");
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
      expect(req.settings.enabled).toBe(false);
      instructions = req.settings.instructions;
    }
    return Response.json({
      type: "settings",
      settings:
        req.purpose === "cover"
          ? { revision: 1, enabled: false, selection: null, instructions }
          : { revision: 1, enabled: true, selection: { instanceId: "provider", model: "example" } },
    });
  });
  await act(() => view.router.navigate({ to: "/settings/prompts", hash: "prompt-context" }));
  const local = page.getByRole("searchbox", { name: "Search prompts" });
  await local.fill("short sentences");
  await expect.element(page.getByRole("button", { name: /Draft a cover letter/ })).toBeVisible();
  await local.fill("import templates");
  await page.getByRole("button", { name: /Import templates/ }).click();
  await page.getByRole("button", { name: "Show", exact: true }).click();
  const original = page.getByRole("region", { name: "Original prompt" });
  await vi.waitFor(() =>
    expect(original.element().textContent).toBe(previewImportPrompt("cv", true)),
  );
  await page.getByRole("combobox", { name: "Document type" }).click();
  await page.getByRole("option", { name: "Cover letter" }).click();
  await vi.waitFor(() =>
    expect(original.element().textContent).toBe(previewImportPrompt("cover", true)),
  );
  await page.getByRole("combobox", { name: "Preview variant" }).click();
  await page.getByRole("option", { name: "Codex (default)", exact: true }).click();
  await vi.waitFor(() =>
    expect(original.element().textContent).toBe(previewImportPrompt("cover", false)),
  );
  await local.fill("Draft a cover letter");
  await page.getByRole("button", { name: /Draft a cover letter/ }).click();
  await page.getByRole("button", { name: "Show", exact: true }).click();
  await vi.waitFor(() =>
    expect(original.element().textContent).toBe(previewCoverLetterPrompt(instructions)),
  );
  await page.getByRole("link", { name: "Edit", exact: true }).click();
  const input = page.getByRole("textbox", { name: "Cover letter instructions" });
  await expect.element(input).toHaveValue(instructions);
  await expect
    .element(page.getByRole("switch", { name: "Draft cover letters for new applications" }))
    .not.toBeChecked();
  expect(actions.every((action) => action === "analysisSettings" || action === "imports")).toBe(
    true,
  );
  await input.fill("Short sentences.");
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect
    .element(page.getByRole("button", { name: "Reset cover letter instructions" }))
    .toBeVisible();
  await page.getByRole("link", { name: "View prompts" }).click();
  await expect.element(page.getByText("Short sentences.", { exact: true })).toBeVisible();
  expect(actions.filter((a) => a === "saveAnalysisSettings")).toHaveLength(1);
  expect(view.writes).toEqual([]);
});
