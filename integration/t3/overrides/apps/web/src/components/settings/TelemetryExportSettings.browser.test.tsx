import type { RpcInput } from "@t3tools/client-runtime/single-server/rpc";
import {
  WS_METHODS,
  type OtlpEndpointCheckResult,
  type ServerObservability,
  type ServerSettings,
} from "@t3tools/contracts/single-server";
import * as Effect from "effect/Effect";
import * as Queue from "effect/Queue";
import type { ReactNode } from "react";
import { describe, expect, it, vi } from "vite-plus/test";
import { userEvent } from "vite-plus/test/browser";

import { answerRpc, installFakeServer } from "../../../test/fakeServer";
import { act, render } from "../../../test/render";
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

import { SettingsScopeProvider, useSettingsScope } from "./SettingsScopeContext";
import { TelemetryExportSettings } from "./TelemetryExportSettings";

async function setup(
  options: {
    saved?: Partial<ServerSettings["observability"]>;
    canCheck?: boolean;
    running?: ServerObservability;
  } = {},
) {
  await using stack = new AsyncDisposableStack();
  const transport = stack.use(installFakeServer([], { providers: [] }));
  transport.config = {
    ...transport.config,
    environment: {
      ...transport.config.environment,
      capabilities: {
        ...transport.config.environment.capabilities,
        otlpEndpointCheck: options.canCheck ?? false,
      },
    },
    settings: {
      ...transport.config.settings,
      observability: { ...transport.config.settings.observability, ...options.saved },
    },
    ...(options.running === undefined ? {} : { observability: options.running }),
  };
  const settingsRequests: RpcInput<typeof WS_METHODS.serverUpdateSettings>[] = [];
  const written = Promise.withResolvers<void>();
  stack.use(
    answerRpc(WS_METHODS.serverUpdateSettings, (input) =>
      Effect.sync(() => {
        if (input.patch.observability === undefined)
          throw new Error("Expected observability settings.");
        settingsRequests.push(input);
        transport.config = {
          ...transport.config,
          settings: {
            ...transport.config.settings,
            observability: {
              ...transport.config.settings.observability,
              ...input.patch.observability,
            },
          },
        };
        written.resolve();
        return transport.config.settings;
      }),
    ),
  );
  const ownership = stack.move();
  return {
    settingsRequests,
    written: written.promise,
    publishSaved: (saved: Partial<ServerSettings["observability"]>) =>
      act(() => {
        transport.config = {
          ...transport.config,
          settings: {
            ...transport.config.settings,
            observability: { ...transport.config.settings.observability, ...saved },
          },
        };
        expect(transport.configSubscribers.size).toBeGreaterThan(0);
        for (const queue of transport.configSubscribers) {
          expect(
            Queue.offerUnsafe(queue, { version: 1, type: "snapshot", config: transport.config }),
          ).toBe(true);
        }
      }),
    [Symbol.asyncDispose]: () => ownership.disposeAsync(),
  };
}

function SettingsConnection() {
  const { connected } = useSettingsScope();
  return <output aria-label="Settings transport">{connected ? "connected" : "pending"}</output>;
}

function settingsTree(children: ReactNode) {
  return (
    <AppAtomRegistryProvider>
      <SettingsScopeProvider search={{}} onChange={() => {}}>
        <SettingsConnection />
        {children}
      </SettingsScopeProvider>
    </AppAtomRegistryProvider>
  );
}

async function renderSettings() {
  await using stack = new AsyncDisposableStack();
  // The original cases start with saved settings already available. Acquire that
  // actual connection/config before mounting the form's initial endpoint checks.
  const screen = stack.use(await render(settingsTree(null)));
  await expect
    .element(screen.getByRole("status", { name: "Settings transport" }))
    .toHaveTextContent("connected");
  await screen.rerender(settingsTree(<TelemetryExportSettings />));
  const ownership = stack.move();
  return { ...screen, [Symbol.asyncDispose]: () => ownership.disposeAsync() };
}

// Client state and request-fencing integration only: endpoint checks are synthetic
// RPC replies, never collector HTTP requests or proof of telemetry export.
describe("TelemetryExportSettings", () => {
  it("does not resend a field the user restored after another client changed it", async () => {
    await using fixture = await setup({ saved: { otlpTracesUrl: "http://old/v1/traces" } });
    await using screen = await renderSettings();

    const { container } = screen;
    const field = (id: string) => container.querySelector<HTMLInputElement>(`#${id}`)!;
    async function replace(id: string, value: string) {
      await userEvent.clear(field(id));
      await userEvent.type(field(id), value);
    }
    await replace("otlpTracesUrl", "http://draft/v1/traces");
    await replace("otlpTracesUrl", "http://old/v1/traces");
    await fixture.publishSaved({ otlpTracesUrl: "http://other/v1/traces" });
    await expect.element(field("otlpTracesUrl")).toHaveValue("http://other/v1/traces");
    await replace("otlpMetricsUrl", "http://new/v1/metrics");
    const save = [...container.querySelectorAll("button")].find(
      (button) => button.textContent === "Save",
    )!;
    await userEvent.click(save);
    await fixture.written;

    expect(fixture.settingsRequests).toEqual([
      {
        patch: { observability: { otlpMetricsUrl: "http://new/v1/metrics" } },
      },
    ]);
    await expect.element(screen.getByText("Saved. Restart the server to apply.")).toBeVisible();
    expect(container.textContent).toContain("Saved. Restart the server to apply.");
  });

  it("reports and tests the endpoint the environment set over an empty setting", async () => {
    await using _fixture = await setup({
      saved: { otlpTracesUrl: "" },
      canCheck: true,
      running: {
        logsDirectoryPath: "/tmp/logs",
        localTracingEnabled: true,
        otlpTracesUrl: "http://collector/v1/traces",
        otlpTracesSource: "environment",
        otlpTracesVariable: "OTEL_EXPORTER_OTLP_ENDPOINT",
        otlpTracesEnabled: true,
        otlpMetricsEnabled: false,
        otlpLogsEnabled: false,
      },
    });
    const requests: RpcInput<typeof WS_METHODS.serverCheckOtlpEndpoint>[] = [];
    using _check = answerRpc(WS_METHODS.serverCheckOtlpEndpoint, (input) =>
      Effect.sync(() => {
        requests.push(input);
        const reply: OtlpEndpointCheckResult = { _tag: "Accepted", latencyMs: 12 };
        return reply;
      }),
    );
    await using screen = await renderSettings();

    await expect
      .element(screen.getByText("Set by environment · Connected · 12 ms"))
      .toBeInTheDocument();
    await expect
      .element(
        screen.getByText("Running: http://collector/v1/traces from OTEL_EXPORTER_OTLP_ENDPOINT"),
      )
      .toBeInTheDocument();
    expect(requests).toEqual([{ signal: "traces", url: "http://collector/v1/traces" }]);
    expect(screen.container.querySelector<HTMLInputElement>("#otlpTracesUrl")!.value).toBe("");

    await userEvent.click(screen.getByRole("button", { name: "Test" }).first());
    await expect
      .element(screen.getByText("Set by environment · Connected · 12 ms"))
      .toBeInTheDocument();

    expect(requests).toEqual([
      { signal: "traces", url: "http://collector/v1/traces" },
      { signal: "traces", url: "http://collector/v1/traces" },
    ]);
  });

  it("can test a corrected URL and reports only the latest attempt when a URL is reused", async () => {
    await using _fixture = await setup({ saved: { otlpTracesUrl: "" }, canCheck: true });
    const first = Promise.withResolvers<OtlpEndpointCheckResult>();
    const corrected = Promise.withResolvers<OtlpEndpointCheckResult>();
    const latest = Promise.withResolvers<OtlpEndpointCheckResult>();
    const replies = [first, corrected, latest];
    using _pending = {
      [Symbol.dispose]() {
        first.resolve({ _tag: "Accepted", latencyMs: 11 });
        corrected.resolve({ _tag: "Accepted", latencyMs: 22 });
        latest.resolve({ _tag: "Accepted", latencyMs: 33 });
      },
    };
    const arrived = replies.map(() => Promise.withResolvers<void>());
    const requests: RpcInput<typeof WS_METHODS.serverCheckOtlpEndpoint>[] = [];
    using _check = answerRpc(WS_METHODS.serverCheckOtlpEndpoint, (input) =>
      Effect.promise(() => {
        const index = requests.length;
        const reply = replies[index];
        const milestone = arrived[index];
        if (reply === undefined || milestone === undefined)
          throw new Error("Unexpected endpoint check.");
        requests.push(input);
        milestone.resolve();
        return reply.promise;
      }),
    );
    await using screen = await renderSettings();

    const traces = screen.getByLabelText("Traces endpoint");
    const testTraces = screen.getByRole("button", { name: "Test" }).first();
    await userEvent.fill(traces, "http://first/v1/traces");
    await userEvent.click(testTraces);
    await expect.element(testTraces).toBeDisabled();

    await userEvent.fill(traces, "http://corrected/v1/traces");
    await expect.element(testTraces).toBeEnabled();
    await userEvent.click(testTraces);
    await expect.element(testTraces).toBeDisabled();

    await userEvent.fill(traces, "http://first/v1/traces");
    await userEvent.click(testTraces);
    await expect.element(testTraces).toBeDisabled();
    await Promise.all(arrived.map((milestone) => milestone.promise));
    expect(requests).toEqual([
      { signal: "traces", url: "http://first/v1/traces" },
      { signal: "traces", url: "http://corrected/v1/traces" },
      { signal: "traces", url: "http://first/v1/traces" },
    ]);

    await act(() => {
      corrected.resolve({ _tag: "Accepted", latencyMs: 22 });
      first.resolve({ _tag: "Accepted", latencyMs: 11 });
      latest.resolve({ _tag: "Accepted", latencyMs: 33 });
    });

    await expect.element(screen.getByText("Connected · 33 ms")).toBeInTheDocument();
  });
});
