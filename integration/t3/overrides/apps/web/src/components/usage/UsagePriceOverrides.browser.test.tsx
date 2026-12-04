import { describe, expect, it, vi } from "vite-plus/test";
import { page, userEvent } from "vite-plus/test/browser";

import { act, render } from "../../../test/render";
import { RegistryContext } from "@effect/atom-react";
import { Atom } from "effect/reactivity";
import { appAtomRegistry } from "~/rpc/atomRegistry";
import { serverSession } from "~/state/session";

import { ServerConfig } from "@t3tools/contracts/single-server";
import * as Schema from "effect/Schema";
const config = Schema.decodeSync(ServerConfig)({
  environment: {
    label: "workstation",
    platform: { os: "linux", arch: "x64" },
    serverVersion: "1.0.0",
    capabilities: { usagePriceOverrides: true, usageModelAliases: true },
  },
  auth: {
    policy: "unsafe-no-auth",
    bootstrapMethods: [],
    sessionMethods: [],
    sessionCookieName: "test",
  },
  cwd: "/workspace/test",
  keybindingsConfigPath: "/workspace/keybindings.json",
  keybindings: [],
  issues: [],
  providers: [],
  availableEditors: [],
  observability: {
    logsDirectoryPath: "/workspace/logs",
    localTracingEnabled: false,
    otlpTracesEnabled: false,
    otlpMetricsEnabled: false,
  },
  settings: {
    usagePriceOverrides: {
      "priced-model": { inputCostPerMillionTokens: 1, outputCostPerMillionTokens: 4 },
    },
    usageModelAliases: { "my-preview": "gpt-4o" },
  },
});

vi.mock(import("~/state/environments"), async (original) => ({
  ...(await original()),
  useServer: () => ({
    label: "workstation",
    displayUrl: window.location.origin,
    connection: {
      desired: true,
      network: "online",
      phase: "connected",
      stage: null,
      attempt: 0,
      generation: 1,
      lastFailure: null,
      retryAt: null,
    },
    serverConfig: config,
    environment: config.environment,
  }),
}));
vi.mock(import("~/state/server"), async (original) => {
  const { Atom } = await import("effect/reactivity");
  const actual = await original();
  const settings = Atom.make(() => config.settings);
  return {
    ...actual,
    serverSettingsAtom: settings,
  };
});
vi.mock(import("~/state/session"), async (original) => {
  const { Atom } = await import("effect/reactivity");
  const actual = await original();
  const { useAtomValue } = await import("@effect/atom-react");
  const { appAtomRegistry } = await import("~/rpc/atomRegistry");
  const session = Atom.make({ mode: "unsafe-no-auth" as const, connected: true });
  return {
    ...actual,
    serverSession: { ...actual.serverSession, accessStateAtom: session },
    useServerScope: () => useAtomValue(session, (access) => access.connected),
    readServerScope: () => appAtomRegistry.get(session).connected,
  };
});
vi.mock(import("~/state/use-atom-command"), async (original) => ({
  ...(await original()),
  useAtomCommand: (() => vi.fn()) as never,
}));

import { UsagePriceOverrides } from "./UsagePriceOverrides";

function connected(value: boolean) {
  const atom = serverSession.accessStateAtom;
  if (
    !Atom.isWritable<
      { mode: "unsafe-no-auth"; connected: boolean },
      { mode: "unsafe-no-auth"; connected: boolean }
    >(atom)
  )
    throw new Error("Expected a writable test access atom.");
  appAtomRegistry.set(atom, { mode: "unsafe-no-auth", connected: value });
}
const renderPrices = (initialModel?: string) => {
  connected(true);
  return render(
    <RegistryContext.Provider value={appAtomRegistry}>
      <UsagePriceOverrides usage={null} initialModel={initialModel} onOpenChange={() => {}} />
    </RegistryContext.Provider>,
  );
};

describe("UsagePriceOverrides", () => {
  it("waits for a price before flagging an unpriced model's new row", async () => {
    await using _screen = await renderPrices("glm-5.3");
    await expect
      .element(page.getByText("Read-only access", { exact: true }))
      .not.toBeInTheDocument();
    const modelId = page.getByLabelText("New model ID");
    await expect.element(modelId).toHaveValue("glm-5.3");

    expect(page.getByRole("alert").elements()).toEqual([]);
    await expect.element(modelId).not.toHaveAttribute("aria-invalid");
    await expect.element(page.getByRole("button", { name: "Save changes" })).toBeDisabled();

    await userEvent.type(page.getByLabelText("Input price for glm-5.3"), "2");
    await expect
      .element(page.getByRole("alert"))
      .toHaveTextContent("Output is required on workstation.");
    await expect.element(page.getByRole("button", { name: "Save changes" })).toBeDisabled();
  });

  it("asks for a model ID once a new row maps to a model", async () => {
    await using _screen = await renderPrices();
    await page.getByRole("button", { name: "Add model price" }).click();
    const modelId = page.getByLabelText("New model ID");
    await expect.element(modelId).toHaveValue("");

    expect(page.getByRole("alert").elements()).toEqual([]);
    await expect.element(modelId).not.toHaveAttribute("aria-invalid");

    await userEvent.type(page.getByLabelText("Map new model to model"), "gpt-4o");
    await expect.element(page.getByRole("alert")).toHaveTextContent("Enter a model ID.");
    await expect.element(modelId).toHaveAttribute("aria-invalid", "true");
    await expect.element(page.getByRole("button", { name: "Save changes" })).toBeDisabled();
  });

  it("leaves no pending change when a mapping goes back to its saved model", async () => {
    await using _screen = await renderPrices();
    const mapTo = page.getByLabelText("Map my-preview to model");
    await userEvent.clear(mapTo);
    await userEvent.type(page.getByLabelText("Input price for my-preview"), "2");
    await userEvent.type(mapTo, "gpt-4o");

    await expect
      .element(page.getByRole("button", { name: "Discard changes" }))
      .not.toBeInTheDocument();
    expect(page.getByRole("alert").elements()).toEqual([]);
    await expect.element(page.getByRole("button", { name: "Save changes" })).toBeDisabled();
  });

  it("keeps typed prices when a priced model's new mapping is cleared", async () => {
    await using _screen = await renderPrices();
    const input = page.getByLabelText("Input price for priced-model");
    await userEvent.clear(input);
    await userEvent.type(input, "2");
    const mapTo = page.getByLabelText("Map priced-model to model");
    await userEvent.type(mapTo, "gpt-4o");
    await userEvent.clear(mapTo);

    await expect.element(input).toHaveValue("2");
    await expect.element(page.getByRole("button", { name: "Save changes" })).toBeEnabled();
    await act(() => connected(false));
    await expect.element(page.getByText("Read-only access", { exact: true })).toBeVisible();
    await expect.element(page.getByRole("button", { name: "Save changes" })).toBeDisabled();
    await act(() => connected(true));
    await expect
      .element(page.getByText("Read-only access", { exact: true }))
      .not.toBeInTheDocument();
    await expect.element(input).toHaveValue("2");
    await expect.element(page.getByRole("button", { name: "Save changes" })).toBeEnabled();
  });
});
