import "~/index.css";

import { RegistryContext } from "@effect/atom-react";
import { threadRef as scopeThreadRef } from "@t3tools/client-runtime/single-server/references";
import {
  type DeviceServiceState,
  type ThreadRef,
  ThreadId,
} from "@t3tools/contracts/single-server";
import { AsyncResult, Atom } from "effect/reactivity";
import { useState } from "react";
import { expect, it, vi } from "vite-plus/test";

import { act, stubGlobal } from "../../../test/render";
import { renderWithNetwork as render } from "../../../test/w02NetworkRender";
import {
  type PreviewMiniPlayerSource,
  selectThreadPreviewMiniPlayer,
  usePreviewMiniPlayerStore,
} from "../../previewMiniPlayerStore";
import { appAtomRegistry } from "../../rpc/atomRegistry";
import { device } from "../../state/device";
import * as deviceState from "../../state/device";
import { ChatCanvas } from "../chat/ChatCanvas";
import { createChatCanvasStore } from "../chat/canvasStore";
import { ThreadPreviewMiniPlayer, useThreadPreviewCanvasSource } from "./ThreadPreviewMiniPlayer";

vi.mock(import("../../state/device"), { spy: true });

function syntheticStream() {
  const resources = new DisposableStack();
  const access = {
    httpBase: `${window.location.origin}/api/device-hub`,
    wsBase: `${window.location.origin.replace(/^http/, "ws")}/api/device-hub`,
    query: {},
    credentials: false,
  } as const;
  const imageUrl = `${access.httpBase}/vendor/serve-sim/helper/phone/stream.mjpeg`;
  const socketUrl = `${access.wsBase}/vendor/serve-sim/helper/ws?device=phone`;
  resources.use(vi.spyOn(deviceState, "useDeviceHubAccess").mockReturnValue(access));
  resources.use(
    vi.spyOn(HTMLImageElement.prototype, "src", "set").mockImplementation((url) => {
      expect(url).toBe(imageUrl);
    }),
  );
  resources.use(stubGlobal("VideoDecoder", undefined));
  Reflect.deleteProperty(globalThis, "VideoDecoder");
  resources.use(
    stubGlobal("fetch", (url: string) => {
      expect(url).toBe(imageUrl);
      return Promise.resolve(new Response("prime"));
    }),
  );
  type Socket = { onmessage?: (event: { data: ArrayBuffer }) => void };
  const opened = Promise.withResolvers<Socket>();
  let starts = 0;
  let stops = 0;
  resources.use(
    stubGlobal(
      "WebSocket",
      class {
        static OPEN = 1;
        readyState = 1;
        constructor(url: string) {
          expect(url).toBe(socketUrl);
          starts += 1;
          opened.resolve(this);
        }
        onmessage?: (event: { data: ArrayBuffer }) => void;
        send() {}
        close() {
          stops += 1;
        }
      },
    ),
  );
  resources.defer(() => expect(stops).toBe(starts));
  return {
    starts: () => starts,
    connected: () => opened.promise,
    async rotate() {
      const socket = await opened.promise;
      const json = new TextEncoder().encode(
        JSON.stringify({
          width: 1_000,
          height: 2_000,
          orientation: "landscape_left",
        }),
      );
      const packet = new Uint8Array(1 + json.length);
      packet[0] = 0x82;
      packet.set(json, 1);
      socket.onmessage?.({ data: packet.buffer });
    },
    [Symbol.dispose]: () => resources.dispose(),
  };
}

const threadRef = scopeThreadRef(ThreadId.make("thread-1"));
const defaultThreadRef = threadRef;
const phone: PreviewMiniPlayerSource = {
  kind: "device",
  hostId: "local",
  deviceId: "phone",
  platform: "ios",
  name: "Phone",
};

function Harness({ threadRef = defaultThreadRef }: { readonly threadRef?: ThreadRef }) {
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
  using stream = syntheticStream();
  using _state = vi
    .spyOn(device, "state")
    .mockReturnValue(Atom.make<AsyncResult.AsyncResult<DeviceServiceState>>(AsyncResult.initial()));
  using _store = {
    [Symbol.dispose]: () => usePreviewMiniPlayerStore.getState().removeThread(threadRef),
  };
  usePreviewMiniPlayerStore.getState().open(threadRef, phone);
  const container = document.createElement("div");
  container.style.cssText = "display:flex;position:fixed;inset:0;width:1200px;height:800px";
  await using screen = await render(
    <RegistryContext.Provider value={appAtomRegistry}>
      <Harness />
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
  await stream.connected();
  const portrait = rect();

  // Held without moving while the device rotates: the frame waits for the release.
  await point(handle("northwest"), "pointerdown", portrait.left, portrait.top, 1);
  await act(() => stream.rotate());
  expect(rect()).toEqual(portrait);

  // The release never arrived, so the next buttonless move ends the gesture where it was held.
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

it("keeps one stream when switching between threads floating the same device", async () => {
  using stream = syntheticStream();
  using _state = vi
    .spyOn(device, "state")
    .mockReturnValue(Atom.make<AsyncResult.AsyncResult<DeviceServiceState>>(AsyncResult.initial()));
  const otherThreadRef = scopeThreadRef(ThreadId.make("thread-2"));
  using _store = {
    [Symbol.dispose]: () => {
      usePreviewMiniPlayerStore.getState().removeThread(threadRef);
      usePreviewMiniPlayerStore.getState().removeThread(otherThreadRef);
    },
  };
  usePreviewMiniPlayerStore.getState().open(threadRef, phone);
  usePreviewMiniPlayerStore.getState().open(otherThreadRef, phone);
  const harness = (ref: ThreadRef) => (
    <RegistryContext.Provider value={appAtomRegistry}>
      <Harness threadRef={ref} />
    </RegistryContext.Provider>
  );
  const container = document.createElement("div");
  container.style.cssText = "display:flex;position:fixed;inset:0;width:1200px;height:800px";
  await using screen = await render(harness(threadRef), { container });
  await stream.connected();
  const first = screen.container.querySelector("canvas");
  expect(first).not.toBeNull();
  expect(stream.starts()).toBe(1);

  await screen.rerender(harness(otherThreadRef));
  expect(screen.container.querySelector("canvas")).toBe(first);
  expect(stream.starts()).toBe(1);
});
