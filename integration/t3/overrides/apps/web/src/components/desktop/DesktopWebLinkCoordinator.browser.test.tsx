import { expect, it, vi } from "vite-plus/test";
import * as Layer from "effect/Layer";
import { stubGlobal } from "../../../test/render";
import { renderWithNetwork as render } from "../../../test/w02NetworkRender";
import { installFakeServer } from "../../../test/fakeServer";
import { AppAtomRegistryProvider } from "../../rpc/atomRegistry";
import { ensureLocalApi } from "../../localApi";
import { useRightPanelStore } from "../../rightPanelStore";

const state = vi.hoisted(() => ({
  openScratchProject: vi.fn(async () => null),
}));
vi.mock(import("../../hooks/useScratchProject"), async (original) => ({
  ...(await original()),
  useScratchProject: () => ({
    scratchWorkspaceRootFor: () => null,
    openScratchProject: state.openScratchProject,
    startScratchThread: async () => {},
  }),
}));
vi.mock(import("../../lib/runtime"), async (original) => {
  const actual = await original();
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
  const [actual, { fakeSessionFactory }] = await Promise.all([
    original(),
    import("../../../test/fakeServer"),
  ]);
  return {
    ...actual,
    sessionLayer: () => Layer.succeed(actual.RpcSessionFactory, fakeSessionFactory),
  };
});

import { DesktopWebLinkCoordinator } from "./DesktopWebLinkCoordinator";

it("opens a plain commit the workspace lacks like any other delivered link", async () => {
  state.openScratchProject.mockClear();
  await using _server = installFakeServer([], { providers: [] });
  const sha = "a".repeat(40);
  const plainCommitUrl = `https://github.com/Effect-TS/effect/commit/${sha}`;
  let deliver: (url: string) => void = () => {
    throw new Error("Link consumer is not installed");
  };
  using _bridge = stubGlobal("desktopBridge", {
    getClientSettings: async () => null,
    webLinks: {
      onOpen: (listener: (url: string) => void) => {
        deliver = listener;
        return () => {};
      },
      setReady: async (ready: boolean) => {
        if (ready) deliver(plainCommitUrl);
      },
    },
  });
  using external = vi.spyOn(ensureLocalApi().shell, "openExternal").mockResolvedValue(undefined);
  useRightPanelStore.setState({ byThreadKey: {}, userActionRevisionByThreadKey: {} });
  await using _coordinator = await render(
    <AppAtomRegistryProvider>
      <DesktopWebLinkCoordinator />
    </AppAtomRegistryProvider>,
  );
  await vi.waitFor(() => expect(state.openScratchProject).toHaveBeenCalledOnce());
  // Handing it to the OS browser would loop when T3 Code is the default browser.
  expect(external).not.toHaveBeenCalled();
  expect(useRightPanelStore.getState().byThreadKey).toEqual({});
});
