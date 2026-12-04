import "~/index.css";
import { RegistryContext } from "@effect/atom-react";
import { ServerConfig } from "@t3tools/contracts/single-server";
import * as Cause from "effect/Cause";
import * as Schema from "effect/Schema";
import { AsyncResult, Atom } from "effect/reactivity";
import { expect, it, vi } from "vite-plus/test";
import { page } from "vite-plus/test/browser";
import { act, render } from "../../test/render";
const config = Schema.decodeSync(ServerConfig)({
  environment: {
    label: "Test server",
    platform: { os: "linux", arch: "x64" },
    serverVersion: "1.0.0",
    capabilities: { serverSelfUpdate: "boot-service" },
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
const state = vi.hoisted(() => ({ update: vi.fn(), toast: vi.fn(), version: "0.0.30" }));
vi.mock(import("~/state/session"), async (original) => {
  const actual = await original();
  const { Atom } = await import("effect/reactivity");
  return {
    ...actual,
    serverSession: {
      ...actual.serverSession,
      accessStateAtom: Atom.make({ mode: "unsafe-no-auth" as const, connected: true }),
    },
  };
});
vi.mock(import("~/state/server"), async (original) => {
  const actual = await original();
  return {
    ...actual,
    useServerConfig: () => ({
      ...config,
      environment: { ...config.environment, serverVersion: state.version },
    }),
  };
});
vi.mock(import("~/state/use-atom-command"), async (original) => ({
  ...(await original()),
  useAtomCommand: (() => state.update) as never,
}));
vi.mock(import("./ui/toast"), async (original) => {
  const actual = await original();
  return { ...actual, toastManager: { ...actual.toastManager, add: state.toast } };
});
import { serverSession } from "~/state/session";
import { appAtomRegistry } from "~/rpc/atomRegistry";
import { resetConfirmDialogForTests } from "~/confirmDialog";
import { ConfirmDialogHost } from "./ConfirmDialogHost";
import { ServerUpdateAction, useServerUpdate, type ServerUpdateTarget } from "./ServerUpdateAction";

function connected(value: boolean) {
  const atom = serverSession.accessStateAtom;
  if (
    !Atom.isWritable<
      { mode: "unsafe-no-auth"; connected: boolean },
      { mode: "unsafe-no-auth"; connected: boolean }
    >(atom)
  )
    throw new Error("Expected a writable test atom.");
  appAtomRegistry.set(atom, { mode: "unsafe-no-auth", connected: value });
}
function setup() {
  state.version = "0.0.30";
  state.update
    .mockReset()
    .mockResolvedValue(AsyncResult.success({ targetVersion: "0.0.31", method: "boot-service" }));
  state.toast.mockReset();
  connected(true);
  resetConfirmDialogForTests();
  return { [Symbol.dispose]: resetConfirmDialogForTests };
}
const action = () => (
  <RegistryContext.Provider value={appAtomRegistry}>
    <ServerUpdateAction
      serverLabel="Test server"
      selfUpdate="boot-service"
      targetVersion="0.0.31"
    />
  </RegistryContext.Provider>
);
it("disables the current-server action after disconnect and does not dispatch", async () => {
  using _state = setup();
  await using screen = await render(action());
  await expect.element(screen.getByRole("button", { name: "Update", exact: true })).toBeEnabled();
  await act(() => connected(false));
  await expect.element(screen.getByRole("button", { name: "Update", exact: true })).toBeDisabled();
  await act(() => screen.container.querySelector("button")!.click());
  expect(state.update).not.toHaveBeenCalled();
});
it("reports current-server failure and permits a later retry", async () => {
  using _state = setup();
  state.update.mockResolvedValueOnce(AsyncResult.failure(Cause.fail(new Error("Download failed"))));
  await using screen = await render(action());
  await screen.getByRole("button", { name: "Update", exact: true }).click();
  await vi.waitFor(() =>
    expect(state.toast).toHaveBeenCalledWith(
      expect.objectContaining({
        type: "error",
        title: "Test server update failed",
        description: "Download failed",
      }),
    ),
  );
  await screen.getByRole("button", { name: "Update", exact: true }).click();
  await vi.waitFor(() => expect(state.update).toHaveBeenCalledTimes(2));
  expect(state.update).toHaveBeenLastCalledWith({ targetVersion: "0.0.31" });
});
it("refuses an unrequested Stable/Nightly crossing on the current server", async () => {
  using _state = setup();
  state.version = "0.0.30-nightly.20261001.1";
  await using screen = await render(action());
  await expect.element(screen.getByText("Switch tracks in About → Update track")).toBeVisible();
  expect(screen.getByRole("button", { name: "Update", exact: true }).query()).toBeNull();
  expect(state.update).not.toHaveBeenCalled();
});
it("the current-server hook preserves checked track metadata and a quiet failure outcome", async () => {
  using _state = setup();
  let update!: ReturnType<typeof useServerUpdate>;
  function Probe({ onReady }: { onReady: (value: ReturnType<typeof useServerUpdate>) => void }) {
    onReady(useServerUpdate());
    return null;
  }
  await using _screen = await render(
    <RegistryContext.Provider value={appAtomRegistry}>
      <Probe
        onReady={(value) => {
          update = value;
        }}
      />
    </RegistryContext.Provider>,
  );
  const target: ServerUpdateTarget = {
    serverLabel: "Test server",
    selfUpdate: "boot-service",
    targetVersion: "0.0.31-nightly.1",
    channel: "nightly",
    targetDatabaseMigration: 72,
  };
  const result = await act(() => update(target, { quiet: true }));
  expect(result).toEqual({ status: "updated" });
  expect(state.update).toHaveBeenCalledWith({
    targetVersion: "0.0.31-nightly.1",
    channel: "nightly",
    targetDatabaseMigration: 72,
  });
  state.update.mockResolvedValueOnce(
    AsyncResult.failure(Cause.fail(new Error("Preflight refused"))),
  );
  expect(await act(() => update(target, { quiet: true }))).toEqual({
    status: "failed",
    message: "Preflight refused",
  });
  expect(state.toast).not.toHaveBeenCalled();
});
it("requires confirmation before restarting the app that hosts this server", async () => {
  using _state = setup();
  let update!: ReturnType<typeof useServerUpdate>;
  function Probe({ onReady }: { onReady: (value: ReturnType<typeof useServerUpdate>) => void }) {
    onReady(useServerUpdate());
    return null;
  }
  await using _screen = await render(
    <RegistryContext.Provider value={appAtomRegistry}>
      <Probe
        onReady={(value) => {
          update = value;
        }}
      />
      <ConfirmDialogHost />
    </RegistryContext.Provider>,
  );
  let pending!: ReturnType<typeof update>;
  await act(() => {
    pending = update({
      serverLabel: "Test server",
      selfUpdate: "desktop-managed",
      targetVersion: "0.0.31",
    });
  });
  await page.getByRole("button", { name: "Cancel", exact: true }).click();
  expect(await pending).toEqual({ status: "skipped" });
  expect(state.update).not.toHaveBeenCalled();
});
