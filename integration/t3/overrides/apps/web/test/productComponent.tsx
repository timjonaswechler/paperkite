import { runAtomCommand } from "@t3tools/client-runtime/single-server/state/runtime";
import type { ReactNode } from "react";
import { expect, vi } from "vite-plus/test";
import { serverConnection } from "~/connection/catalog";
import { AppAtomRegistryProvider, appAtomRegistry } from "~/rpc/atomRegistry";
import { readServer } from "~/state/environments";
import { serverPresentationAtom } from "~/state/presentation";
import { act, render, type RenderOptions } from "./render";

export async function setProductConnected(connected: boolean) {
  const command = connected ? serverConnection.connect : serverConnection.disconnect;
  const result = await act(() => runAtomCommand(appAtomRegistry, command, undefined));
  expect(result._tag).toBe("Success");
  await vi.waitFor(() => {
    expect(readServer().connection.phase).toBe(connected ? "connected" : "available");
    expect(readServer().connection.desired).toBe(connected);
  });
}

export async function renderProduct(ui: ReactNode, options?: RenderOptions) {
  await using stack = new AsyncDisposableStack();
  stack.defer(appAtomRegistry.mount(serverPresentationAtom));
  const wrap = (node: ReactNode) => <AppAtomRegistryProvider>{node}</AppAtomRegistryProvider>;
  const screen = stack.use(await render(wrap(ui), options));
  await vi.waitFor(() => {
    expect(readServer().connection.phase).toBe("connected");
    expect(readServer().serverConfig).not.toBeNull();
  });
  const resources = stack.move();
  return Object.assign({}, screen, {
    rerender: (node: ReactNode) => screen.rerender(wrap(node)),
    [Symbol.asyncDispose]: () => resources.disposeAsync(),
  });
}
