import { RegistryContext } from "@effect/atom-react";
import {
  ServerConfig,
  ProviderDriverKind,
  ProviderInstanceId,
  type ServerProvider,
} from "@t3tools/contracts/single-server";
import * as Schema from "effect/Schema";
const decodeServerConfig = Schema.decodeSync(ServerConfig);
import * as Cause from "effect/Cause";
import { AsyncResult } from "effect/reactivity";
import { expect, it, vi } from "vite-plus/test";
import { page, userEvent } from "vite-plus/test/browser";
import "~/index.css";
import { render } from "../../../test/render";
const state = vi.hoisted(() => ({
  providers: [] as ServerProvider[],
  update: vi.fn(),
  refresh: vi.fn(),
}));
vi.mock(import("../../state/environments"), async (original) => {
  const actual = await original();
  return {
    ...actual,
    useServerProviders: () => state.providers,
    useServer: () => {
      const config = decodeServerConfig({
        environment: {
          label: "Current server",
          platform: { os: "linux", arch: "x64" },
          serverVersion: "1.0.0",
          capabilities: {},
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
        settings: {},
      });
      return {
        label: "Current server",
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
      };
    },
  };
});
vi.mock(import("../../state/server"), async (original) => {
  const actual = await original();
  const { Atom } = await import("effect/reactivity");
  return {
    ...actual,
    server: {
      ...actual.server,
      updateStateAtom: Atom.make({ status: "idle" as const }),
      updateServer: { ...actual.server.updateServer, permissionAtom: () => Atom.make(false) },
    },
  };
});
vi.mock(import("../../state/session"), async (original) => ({
  ...(await original()),
  useServerScope: () => true,
}));
vi.mock(import("../../state/entities"), async (original) => ({
  ...(await original()),
  useQuietThreadShells: () => [],
}));
vi.mock(import("../../state/desktopUpdate"), async (original) => ({
  ...(await original()),
  useDesktopUpdateState: () => null,
}));
vi.mock(import("../../state/use-atom-command"), async (original) => {
  const { server } = await import("../../state/server");
  return {
    ...(await original()),
    useAtomCommand: ((command: unknown) =>
      command === server.updateProvider ? state.update : state.refresh) as never,
  };
});
import { appAtomRegistry } from "~/rpc/atomRegistry";
import { resetConfirmDialogForTests } from "~/confirmDialog";
import { ConfirmDialogHost } from "../ConfirmDialogHost";
import { SidebarUpdatePill } from "./SidebarUpdatePill";
function setup() {
  const provider: ServerProvider = {
    instanceId: ProviderInstanceId.make("codex-work"),
    driver: ProviderDriverKind.make("codex"),
    displayName: "Work Codex",
    enabled: true,
    installed: true,
    version: "1.0.0",
    status: "ready",
    auth: { status: "authenticated" },
    checkedAt: "2026-10-21T00:00:00.000Z",
    models: [],
    slashCommands: [],
    skills: [],
    versionAdvisory: {
      status: "behind_latest",
      currentVersion: "1.0.0",
      latestVersion: "1.1.0",
      updateCommand: "npm install -g @openai/codex",
      canUpdate: true,
      checkedAt: "2026-10-21T00:00:00.000Z",
      message: "Update available.",
    },
  };
  state.providers = [provider];
  state.update
    .mockReset()
    .mockResolvedValue(AsyncResult.success({ providers: [{ ...provider, version: "1.1.0" }] }));
  state.refresh.mockReset();
  resetConfirmDialogForTests();
  return { [Symbol.dispose]: resetConfirmDialogForTests };
}
const panel = () => (
  <RegistryContext.Provider value={appAtomRegistry}>
    <SidebarUpdatePill />
    <ConfirmDialogHost />
  </RegistryContext.Provider>
);
it("returns keyboard focus to the current Updates trigger after closing its popover", async () => {
  using _state = setup();
  await using screen = await render(panel());
  const trigger = screen.getByRole("button", { name: "Updates", exact: true });
  await trigger.click();
  await expect.element(page.getByRole("list", { name: "Update results" })).toBeVisible();
  await userEvent.keyboard("{Escape}");
  await expect.element(trigger).toHaveFocus();
  await userEvent.keyboard("{Enter}");
  await expect.element(page.getByRole("button", { name: "Update all", exact: true })).toHaveFocus();
  await userEvent.keyboard("{Enter}");
  const cancel = page.getByRole("alertdialog").getByRole("button", { name: "Cancel", exact: true });
  await expect.element(cancel).toHaveFocus();
  await userEvent.keyboard("{Enter}");
  await expect.element(page.getByRole("alertdialog")).not.toBeInTheDocument();
  await expect.element(trigger).toHaveFocus();
  expect(state.update).not.toHaveBeenCalled();
});
it("pointer cancellation leaves work undispatched and does not refocus the outer Updates trigger", async () => {
  using _state = setup();
  await using screen = await render(panel());
  const trigger = screen.getByRole("button", { name: "Updates", exact: true });
  await trigger.click();
  await page.getByRole("button", { name: "Update all", exact: true }).click();
  await page.getByRole("button", { name: "Cancel", exact: true }).click();
  await expect.element(page.getByRole("alertdialog")).not.toBeInTheDocument();
  expect(state.update).not.toHaveBeenCalled();
  expect(document.activeElement).not.toBe(trigger.element());
});
it("renders current provider inputs and settled failure in the real result list", async () => {
  using _state = setup();
  state.update.mockResolvedValueOnce(AsyncResult.failure(Cause.fail(new Error("Install denied"))));
  await using screen = await render(panel());
  const trigger = screen.getByRole("button", { name: "Updates", exact: true });
  await trigger.click();
  const list = page.getByRole("list", { name: "Update results" });
  await expect.element(list.getByText("Work Codex", { exact: true })).toBeVisible();
  await expect.element(list.getByText("1.1.0", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Update all", exact: true }).click();
  expect(state.update).not.toHaveBeenCalled();
  await page.getByRole("button", { name: "Confirm", exact: true }).click();
  await vi.waitFor(() =>
    expect(state.update).toHaveBeenCalledExactlyOnceWith({
      provider: "codex",
      instanceId: "codex-work",
    }),
  );
  await expect.element(page.getByRole("alertdialog")).not.toBeInTheDocument();
  await userEvent.keyboard("{Escape}");
  await expect.element(trigger).toHaveAttribute("aria-expanded", "false");
  await trigger.click();
  await expect.element(list.getByText("Failed", { exact: true })).toBeVisible();
  await expect.element(list.getByText(/Install denied/)).toBeVisible();
});
