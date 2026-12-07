import { ThreadId, WS_METHODS } from "@t3tools/contracts/single-server";
import * as Effect from "effect/Effect";
import { expect, it, vi } from "vite-plus/test";
import { page, userEvent } from "vite-plus/test/browser";

import { answerRpc, installFakeServer } from "../../../test/fakeServer";
import { act } from "../../../test/render";
import { renderProduct as render, setProductConnected } from "../../../test/productComponent";
import type { ActiveProjectTarget } from "~/hooks/useActiveProjectTarget";
import { useRightPanelStore } from "../../rightPanelStore";
import { ProjectContentSearchDialog } from "./ProjectContentSearchDialog";

const threadRef = { threadId: ThreadId.make("thread") };
const target = {
  cwd: "/workspace",
  projectName: "workspace",
  threadRef,
} satisfies ActiveProjectTarget;
const matches = [
  { path: "a.ts", lineNumber: 1, lineContent: "計画", matchRanges: [] },
  { path: "b.ts", lineNumber: 2, lineContent: "計画", matchRanges: [] },
  { path: "c.ts", lineNumber: 3, lineContent: "計画", matchRanges: [] },
];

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
vi.mock("~/hooks/useActiveProjectTarget", () => ({ useActiveProjectTarget: () => target }));
vi.mock("~/hooks/useTheme", () => ({
  useRenderedAppearance: () => "light",
  useTheme: () => ({ theme: "t3-chat", resolvedTheme: "light", appearanceMode: "light" }),
}));

it("ignores composing keys in the search", async () => {
  await using _server = installFakeServer([], { providers: [] });
  const search = vi.fn(() => Effect.succeed({ matches, truncated: false }));
  using _search = answerRpc(WS_METHODS.projectsSearchContents, search);
  using openFile = vi.spyOn(useRightPanelStore.getState(), "openFile").mockImplementation(() => {});
  const onOpenChange = vi.fn();
  await using _screen = await render(<ProjectContentSearchDialog onOpenChange={onOpenChange} />);
  const input = page.getByRole("combobox");
  await input.fill("計画");
  await expect.element(page.getByText("3 results in 3 files")).toBeVisible();
  expect(search).toHaveBeenCalledWith(
    expect.objectContaining({ cwd: "/workspace", query: "計画" }),
  );

  for (const composition of [
    { key: "ArrowDown", isComposing: true, keyCode: 40 },
    { key: "ArrowDown", isComposing: false, keyCode: 229 },
    { key: "Enter", isComposing: true, keyCode: 13 },
    { key: "Enter", isComposing: false, keyCode: 229 },
  ]) {
    const event = new KeyboardEvent("keydown", { ...composition, bubbles: true, cancelable: true });
    await act(() => input.element().dispatchEvent(event));
  }
  expect(onOpenChange).not.toHaveBeenCalled();
  expect(openFile).not.toHaveBeenCalled();

  await setProductConnected(false);
  await userEvent.keyboard("{Enter}");
  expect(onOpenChange).not.toHaveBeenCalled();
  expect(openFile).not.toHaveBeenCalled();
  await setProductConnected(true);
  await expect.element(input).toBeEnabled();
  await expect.element(page.getByText("3 results in 3 files")).toBeVisible();
  await input.click();
  await userEvent.keyboard("{Enter}");
  expect(onOpenChange).toHaveBeenCalledExactlyOnceWith(false);
  expect(openFile).toHaveBeenCalledExactlyOnceWith(threadRef, "a.ts", 1);
});
