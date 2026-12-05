import "~/index.css";

import { RegistryContext } from "@effect/atom-react";
import { threadRef as scopeThreadRef } from "@t3tools/client-runtime/single-server/references";
import {
  type PreviewSessionSnapshot,
  type ThreadRef,
  ThreadId,
} from "@t3tools/contracts/single-server";
import { useState } from "react";
import { expect, it } from "vite-plus/test";

import { act } from "../../../test/render";
import { renderWithNetwork as render } from "../../../test/w02NetworkRender";
import {
  browserMiniPlayerSource,
  selectThreadPreviewMiniPlayer,
  usePreviewMiniPlayerStore,
} from "../../previewMiniPlayerStore";
import { applyPreviewServerSnapshot, resetPreviewStateForTests } from "../../previewStateStore";
import { appAtomRegistry } from "../../rpc/atomRegistry";
import { ChatCanvas } from "../chat/ChatCanvas";
import { createChatCanvasStore } from "../chat/canvasStore";
import { ThreadPreviewMiniPlayer, useThreadPreviewCanvasSource } from "./ThreadPreviewMiniPlayer";

const threadRef = scopeThreadRef(ThreadId.make("thread-1"));
function Harness({ threadRef }: { readonly threadRef: ThreadRef }) {
  const [store] = useState(createChatCanvasStore);
  const miniPlayer = usePreviewMiniPlayerStore((state) =>
    selectThreadPreviewMiniPlayer(state.byThreadKey, threadRef),
  );
  const preview = useThreadPreviewCanvasSource(threadRef, miniPlayer);
  return (
    <ChatCanvas store={store} threadRef={threadRef} preview={preview} composerOverlayElement={null}>
      {miniPlayer ? (
        <ThreadPreviewMiniPlayer threadRef={threadRef} miniPlayer={miniPlayer} />
      ) : null}
    </ChatCanvas>
  );
}

it("holds its frame through a source change and stops when the gesture is interrupted", async () => {
  resetPreviewStateForTests();
  using _store = {
    [Symbol.dispose]: () => {
      usePreviewMiniPlayerStore.getState().removeThread(threadRef);
      resetPreviewStateForTests();
    },
  };
  const snapshot: PreviewSessionSnapshot = {
    threadId: threadRef.threadId,
    tabId: "tab_browser",
    runtime: "server",
    navStatus: { _tag: "Loading", url: window.location.origin, title: "Synthetic preview" },
    canGoBack: false,
    canGoForward: false,
    updatedAt: "2026-12-01T00:00:00Z",
    viewport: { _tag: "freeform", width: 1_000, height: 2_000 },
  };
  applyPreviewServerSnapshot(threadRef, snapshot);
  usePreviewMiniPlayerStore.getState().open(threadRef, browserMiniPlayerSource(snapshot.tabId));
  const container = document.createElement("div");
  container.style.cssText = "display:flex;position:fixed;inset:0;width:1200px;height:800px";
  await using screen = await render(
    <RegistryContext.Provider value={appAtomRegistry}>
      <Harness threadRef={threadRef} />
    </RegistryContext.Provider>,
    { container },
  );
  const player = screen.container.querySelector<HTMLElement>("[data-preview-mini-player]")!;
  const handle = (direction: string) =>
    player.querySelector<HTMLElement>(`[data-preview-mini-player-resize="${direction}"]`)!;
  const rect = () => {
    const { left, top, right, bottom } = player.getBoundingClientRect();
    return { left, top, right, bottom };
  };
  const point = (target: HTMLElement, type: string, x: number, y: number, buttons: number) =>
    act(() =>
      target.dispatchEvent(
        new PointerEvent(type, {
          pointerId: 1,
          pointerType: "mouse",
          isPrimary: true,
          button: type === "pointermove" ? -1 : 0,
          buttons,
          clientX: x,
          clientY: y,
          bubbles: true,
          cancelable: true,
        }),
      ),
    );
  const portrait = rect();
  await point(handle("northwest"), "pointerdown", portrait.left, portrait.top, 1);
  await act(() =>
    applyPreviewServerSnapshot(threadRef, {
      ...snapshot,
      viewport: { _tag: "freeform", width: 2_000, height: 1_000 },
    }),
  );
  expect(rect()).toEqual(portrait);

  await point(handle("northwest"), "pointermove", portrait.left - 200, portrait.top - 200, 0);
  const landscape = rect();
  expect({ right: landscape.right, bottom: landscape.bottom }).toEqual({
    right: portrait.right,
    bottom: portrait.bottom,
  });
  expect(landscape.right - landscape.left).toBe(2 * (landscape.bottom - landscape.top));
  await point(handle("northwest"), "pointermove", portrait.left - 300, portrait.top - 300, 1);
  expect(rect()).toEqual(landscape);

  await point(handle("west"), "pointerdown", landscape.left, landscape.top + 10, 1);
  await act(() => window.dispatchEvent(new Event("blur")));
  await point(handle("west"), "pointermove", landscape.left - 100, landscape.top + 10, 1);
  expect(rect()).toEqual(landscape);
});
