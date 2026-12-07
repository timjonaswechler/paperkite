import { createMemoryHistory } from "@tanstack/react-router";
import { threadRef } from "@t3tools/client-runtime/single-server/references";
import { compileResolvedKeybindingsConfig } from "@t3tools/shared/keybindings";
import { DEFAULT_CLIENT_SETTINGS } from "@t3tools/contracts/settings";
import { WS_METHODS } from "@t3tools/contracts/single-server";
import * as Effect from "effect/Effect";
import { expect, it, vi } from "vite-plus/test";
import { page, userEvent } from "vite-plus/test/browser";

import { AppRoot } from "~/AppRoot";
// The thread route loads ChatView lazily; its first transform would eat the test's timeout.
import "~/components/ChatView";
import { __setClientSettingsForTests } from "~/hooks/useSettings";
import { useRightPanelStore } from "~/rightPanelStore";
import { getRouter } from "~/router";
import { answerRpc, installFakeServer, threadWithHistory } from "../../test/fakeServer";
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

// Product connection, descriptor decoding and state stay real above this transport boundary.
vi.mock(import("@t3tools/client-runtime/single-server/session"), async (original) => {
  const actual = await original();
  const { fakeSessionFactory } = await import("../../test/fakeServer");
  const Layer = await import("effect/Layer");
  return {
    ...actual,
    sessionLayer: () => Layer.succeed(actual.RpcSessionFactory, fakeSessionFactory),
  };
});

vi.mock(import("~/rpc/requestLatencyState"), async (original) => ({
  ...(await original()),
  trackRpcRequestSent: () => {},
}));

it("leaves thread shortcuts and their hints to the preview when their rules exclude it", async () => {
  const [first, second] = [threadWithHistory("thread-a", 1), threadWithHistory("thread-b", 1)];
  await using _server = installFakeServer([first, second], {
    serverBrowser: true,
    keybindings: compileResolvedKeybindingsConfig([
      { key: "mod+shift+]", command: "thread.next", when: "!previewFocus && !previewOpen" },
      { key: "mod+1", command: "thread.jump.1", when: "!previewFocus" },
    ]),
  });
  const previewThreads: string[] = [];
  using _preview = answerRpc(WS_METHODS.previewList, ({ threadId }) =>
    Effect.sync(() => {
      previewThreads.push(threadId);
      return { sessions: [], serverEpoch: "b03-synthetic-preview", revision: 1 };
    }),
  );
  using _platform = vi.spyOn(navigator, "platform", "get").mockReturnValue("Linux x86_64");
  __setClientSettingsForTests({
    ...DEFAULT_CLIENT_SETTINGS,
    onboardingCompletedAt: "2026-01-01T00:00:00.000Z",
  });
  await page.viewport(1400, 900);
  const router = getRouter(createMemoryHistory({ initialEntries: [`/threads/${first.id}`] }));
  await router.load();
  await using _app = await render(<AppRoot router={router} />, {
    // AppRoot brings its own router.
    router: false,
  });
  await expect.element(page.getByText(`Thread ${second.id}`).first()).toBeVisible();

  const previewChrome = document.createElement("div");
  previewChrome.dataset.previewPanelMode = "browser";
  previewChrome.innerHTML = '<button type="button">Reload</button>';
  document.body.append(previewChrome);
  using _chrome = { [Symbol.dispose]: () => previewChrome.remove() };

  const press = () => userEvent.keyboard("{Control>}{Shift>}]{/Shift}{/Control}");
  const jumpHint = () => document.querySelector("[data-jump-hint]");
  const whileHoldingControl = async (assertJumpHints: () => void) => {
    // Every deadline reads as due on subscribe, so hints skip the hold delay.
    let now = Date.parse("2026-01-01T00:00:00.000Z");
    using _clock = vi.spyOn(Date, "now").mockImplementation(() => (now += 1000));
    await userEvent.keyboard("{Control>}");
    await act(() => {});
    await vi.waitFor(assertJumpHints);
    await userEvent.keyboard("{/Control}");
  };
  const firstPath = `/threads/${first.id}`;

  await userEvent.click(page.getByRole("button", { name: "Reload" }));
  await press();
  expect(router.history.location.pathname).toBe(firstPath);
  await whileHoldingControl(() => expect(jumpHint()).toBeNull());

  const firstRef = threadRef(first.id);
  await act(() => useRightPanelStore.getState().openBrowser(firstRef, null));
  await vi.waitFor(() => expect(previewThreads).toContain(first.id));
  if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
  await press();
  expect(router.history.location.pathname).toBe(firstPath);

  await act(() => useRightPanelStore.getState().close(firstRef));
  await press();
  await vi.waitFor(() => expect(router.history.location.pathname).toBe(`/threads/${second.id}`));
  await whileHoldingControl(() => expect(jumpHint()).not.toBeNull());
});
