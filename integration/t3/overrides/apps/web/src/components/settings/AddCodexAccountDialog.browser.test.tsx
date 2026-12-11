import {
  ProviderDriverKind,
  ProviderInstanceId,
  WS_METHODS,
  type ServerProvider,
} from "@t3tools/contracts/single-server";
import type { RpcInput } from "@t3tools/client-runtime/single-server/rpc";
import * as Effect from "effect/Effect";
import * as Queue from "effect/Queue";
import { useState } from "react";
import { page, userEvent } from "vite-plus/test/browser";
import { describe, expect, it, vi } from "vite-plus/test";

import { act, render } from "../../../test/render";
import { answerRpc, installFakeServer } from "../../../test/fakeServer";
import { AppAtomRegistryProvider } from "../../rpc/atomRegistry";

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
vi.mock(import("@t3tools/client-runtime/single-server/session"), async (original) => {
  const [actual, { fakeSessionFactory }, Layer] = await Promise.all([
    original(),
    import("../../../test/fakeServer"),
    import("effect/Layer"),
  ]);
  return {
    ...actual,
    sessionLayer: () => Layer.succeed(actual.RpcSessionFactory, fakeSessionFactory),
  };
});

import { AddCodexAccountDialog } from "./AddCodexAccountDialog";

function codexProvider(
  instanceId: ProviderInstanceId,
  auth: ServerProvider["auth"],
): ServerProvider {
  return {
    instanceId,
    driver: ProviderDriverKind.make("codex"),
    installed: true,
    enabled: true,
    version: "test-version",
    status: "ready",
    auth,
    checkedAt: "2026-09-02T00:00:00.000Z",
    models: [],
    skills: [],
    slashCommands: [],
    setup: { canAuthenticate: true, canInstall: false },
  };
}

function Owner({
  onClose,
  onAccountCreated,
}: {
  readonly onClose: () => void;
  readonly onAccountCreated: (instanceId: ProviderInstanceId) => void;
}) {
  const [shown, setShown] = useState(true);
  return shown ? (
    <AddCodexAccountDialog
      onClose={() => {
        onClose();
        setShown(false);
      }}
      onAccountCreated={onAccountCreated}
      renderSetup={() => <p>Sign in to ChatGPT</p>}
    />
  ) : null;
}

describe("AddCodexAccountDialog", () => {
  it("plays its close animation before the owner unmounts it once the account connects", async () => {
    await using server = installFakeServer([], { providers: [] });
    const written = Promise.withResolvers<RpcInput<typeof WS_METHODS.serverUpdateSettings>>();
    using _settings = answerRpc(WS_METHODS.serverUpdateSettings, (input) =>
      Effect.sync(() => {
        const instances = input.patch.providerInstances;
        if (instances === undefined) throw new Error("Expected the new account's provider patch.");
        server.config = {
          ...server.config,
          settings: { ...server.config.settings, providerInstances: instances },
        };
        written.resolve(input);
        return server.config.settings;
      }),
    );
    const created = Promise.withResolvers<ProviderInstanceId>();
    const onClose = vi.fn();
    const onAccountCreated = vi.fn((instanceId: ProviderInstanceId) => created.resolve(instanceId));
    // A long exit transition that the test finishes by hand, so the close is
    // observable mid-animation without waiting on real time.
    const style = document.createElement("style");
    style.textContent = `[data-slot="dialog-popup"] { transition: opacity 600s; }
      [data-slot="dialog-popup"][data-ending-style] { opacity: 0; }`;
    document.head.append(style);
    using _style = { [Symbol.dispose]: () => style.remove() };
    await using _screen = await render(
      <AppAtomRegistryProvider>
        <Owner onClose={onClose} onAccountCreated={onAccountCreated} />
      </AppAtomRegistryProvider>,
    );

    await expect.element(page.getByRole("button", { name: "Continue" })).toBeEnabled();
    await userEvent.click(page.getByRole("button", { name: "Continue" }));
    const request = await written.promise;
    const instanceId = await created.promise;
    expect(request.patch.providerInstances?.[instanceId]).toMatchObject({
      driver: ProviderDriverKind.make("codex"),
      displayName: "ChatGPT - Personal",
      enabled: true,
      config: { enabled: true, setupMode: "managed" },
    });
    expect(onClose).not.toHaveBeenCalled();

    await act(() => {
      server.config = {
        ...server.config,
        providers: [codexProvider(instanceId, { status: "unauthenticated" })],
      };
      expect(server.configSubscribers.size).toBeGreaterThan(0);
      for (const queue of server.configSubscribers) {
        expect(
          Queue.offerUnsafe(queue, { version: 1, type: "snapshot", config: server.config }),
        ).toBe(true);
      }
    });
    // Telling the owner about the account does not skip the dialog's own sign-in.
    await expect.element(page.getByText("Sign in to ChatGPT")).toBeVisible();

    await act(() => {
      server.config = {
        ...server.config,
        providers: [
          codexProvider(instanceId, { status: "authenticated", subscriptionSharing: true }),
        ],
      };
      expect(server.configSubscribers.size).toBeGreaterThan(0);
      for (const queue of server.configSubscribers) {
        expect(
          Queue.offerUnsafe(queue, { version: 1, type: "snapshot", config: server.config }),
        ).toBe(true);
      }
    });
    // Closing the dialog starts its exit animation; unmounting now would cut it off.
    await vi.waitFor(() => expect(document.getAnimations()).not.toHaveLength(0));
    expect(onClose).not.toHaveBeenCalled();

    await act(() => {
      for (const animation of document.getAnimations()) animation.finish();
    });
    await vi.waitFor(() => expect(onClose).toHaveBeenCalledTimes(1));
    // onClose runs before the owner's unmount commits, so wait for the dialog to leave the DOM.
    await expect.element(page.getByRole("dialog")).not.toBeInTheDocument();
  });
});
