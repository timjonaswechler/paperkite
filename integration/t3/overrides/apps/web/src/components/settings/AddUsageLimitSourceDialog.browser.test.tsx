import type { RpcInput, RpcSuccess } from "@t3tools/client-runtime/single-server/rpc";
import { UsageLimitSourceId } from "@t3tools/contracts";
import { WS_METHODS } from "@t3tools/contracts/single-server";
import * as Effect from "effect/Effect";
import * as Queue from "effect/Queue";
import { page, userEvent } from "vite-plus/test/browser";
import { describe, expect, it, vi } from "vite-plus/test";

import { answerRpc, installFakeServer } from "../../../test/fakeServer";
import { render } from "../../../test/render";
import { AppAtomRegistryProvider } from "../../rpc/atomRegistry";
import { useServerAccessState } from "../../state/session";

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

import { AddUsageLimitSourceDialog } from "./AddUsageLimitSourceDialog";

function SettingsConnection() {
  const access = useServerAccessState();
  return (
    <output aria-label="Settings transport">
      {access.data.connected ? "connected" : "pending"}
    </output>
  );
}

// Synthetic client submission only: no hub request or real secret storage.
describe("AddUsageLimitSourceDialog", () => {
  it("adds the hub when Enter is pressed in a field", async () => {
    await using server = installFakeServer([], { providers: [] });
    const requests: RpcInput<typeof WS_METHODS.serverUpdateSettings>[] = [];
    const written = Promise.withResolvers<void>();
    using _settings = answerRpc(WS_METHODS.serverUpdateSettings, (input) =>
      Effect.sync(() => {
        requests.push(input);
        const readSettings: RpcSuccess<typeof WS_METHODS.serverUpdateSettings> = {
          ...server.config.settings,
          usageLimitSources: {
            [UsageLimitSourceId.make("cliproxy-hub.example.ts.net-8318")]: {
              kind: "cliproxy",
              url: "https://hub.example.ts.net:8318",
              // The actual read-settings ABI uses six bullets, never the submitted key.
              managementKey: "••••••",
              enabled: true,
            },
          },
        };
        server.config = { ...server.config, settings: readSettings };
        expect(server.configSubscribers.size).toBeGreaterThan(0);
        for (const queue of server.configSubscribers) {
          expect(
            Queue.offerUnsafe(queue, { version: 1, type: "snapshot", config: server.config }),
          ).toBe(true);
        }
        written.resolve();
        return readSettings;
      }),
    );
    const onOpenChange = vi.fn();
    await using screen = await render(
      <AppAtomRegistryProvider>
        <SettingsConnection />
        <AddUsageLimitSourceDialog
          open
          onOpenChange={onOpenChange}
          environmentLabel="This Mac"
          sources={{}}
        />
      </AppAtomRegistryProvider>,
    );
    await expect
      .element(
        screen.container.querySelector<HTMLOutputElement>(
          'output[aria-label="Settings transport"]',
        )!,
      )
      .toHaveTextContent("connected");

    await userEvent.type(page.getByLabelText("Hub URL"), "https://hub.example.ts.net:8318");
    await userEvent.type(page.getByLabelText("Management key"), "secret-key{Enter}");
    await written.promise;

    expect(requests).toEqual([
      {
        patch: {
          usageLimitSources: {
            "cliproxy-hub.example.ts.net-8318": {
              kind: "cliproxy",
              url: "https://hub.example.ts.net:8318",
              managementKey: "secret-key",
              enabled: true,
            },
          },
        },
      },
    ]);
    expect(onOpenChange).toHaveBeenCalledWith(false);
    expect(
      server.config.settings.usageLimitSources[
        UsageLimitSourceId.make("cliproxy-hub.example.ts.net-8318")
      ]?.managementKey,
    ).toBe("••••••");
  });
});
