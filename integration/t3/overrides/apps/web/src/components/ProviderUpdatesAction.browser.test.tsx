import { RegistryContext } from "@effect/atom-react";
import {
  ProviderDriverKind,
  ProviderInstanceId,
  type ServerProvider,
} from "@t3tools/contracts/single-server";
import * as Cause from "effect/Cause";
import { AsyncResult, Atom } from "effect/reactivity";
import { expect, it, vi } from "vite-plus/test";
import { act, render } from "../../test/render";

const state = vi.hoisted(() => ({
  providers: [] as ServerProvider[],
  update: vi.fn(),
  refresh: vi.fn(),
}));
vi.mock(import("~/state/session"), async (original) => {
  const actual = await original();
  const { Atom } = await import("effect/reactivity");
  const { useAtomValue } = await import("@effect/atom-react");
  const accessStateAtom = Atom.make({ mode: "unsafe-no-auth" as const, connected: false });
  return {
    ...actual,
    serverSession: { ...actual.serverSession, accessStateAtom },
    useServerScope: () => useAtomValue(accessStateAtom, (access) => access.connected),
  };
});
vi.mock(import("~/state/environments"), async (original) => {
  const actual = await original();
  const { useServerScope } = await import("~/state/session");
  return {
    ...actual,
    useServerProviders: () => state.providers,
    useServer: () => {
      const current = actual.useServer();
      const connected = useServerScope("providers:manage");
      return {
        ...current,
        connection: { ...current.connection, phase: connected ? "connected" : "offline" },
      };
    },
  };
});
vi.mock(import("~/state/use-atom-command"), async (original) => {
  const { server } = await import("~/state/server");
  return {
    ...(await original()),
    useAtomCommand: ((command: unknown) =>
      command === server.refreshProviders ? state.refresh : state.update) as never,
  };
});
import { serverSession } from "~/state/session";
import { appAtomRegistry } from "~/rpc/atomRegistry";
import { toastManager } from "./ui/toast";
import { useCheckProviderUpdates, useProviderUpdates } from "./ProviderUpdatesAction";
const provider: ServerProvider = {
  instanceId: ProviderInstanceId.make("codex"),
  driver: ProviderDriverKind.make("codex"),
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
  state.providers = [provider];
  state.update.mockReset().mockResolvedValue(AsyncResult.success({ providers: [provider] }));
  state.refresh.mockReset().mockResolvedValue(AsyncResult.success({ providers: [provider] }));
  connected(false);
}
it("dispatches neither updates nor checks before connection and stops offering them after disconnect", async () => {
  setup();
  let updates!: ReturnType<typeof useProviderUpdates>;
  let check!: ReturnType<typeof useCheckProviderUpdates>;
  function Probe({
    onReady,
  }: {
    onReady: (
      updates: ReturnType<typeof useProviderUpdates>,
      check: ReturnType<typeof useCheckProviderUpdates>,
    ) => void;
  }) {
    onReady(useProviderUpdates(), useCheckProviderUpdates());
    return null;
  }
  await using _screen = await render(
    <RegistryContext.Provider value={appAtomRegistry}>
      <Probe
        onReady={(nextUpdates, nextCheck) => {
          updates = nextUpdates;
          check = nextCheck;
        }}
      />
    </RegistryContext.Provider>,
  );
  expect(updates.candidates).toEqual([]);
  await act(async () => {
    await updates.updateAll({ quiet: true });
    await check();
  });
  expect(state.update).not.toHaveBeenCalled();
  expect(state.refresh).not.toHaveBeenCalled();
  await act(() => connected(true));
  expect(updates.candidates.map((candidate) => candidate.instanceId)).toEqual([
    provider.instanceId,
  ]);
  await act(async () => {
    await updates.updateAll({ quiet: true });
    await check();
  });
  expect(state.update).toHaveBeenCalledExactlyOnceWith({
    provider: provider.driver,
    instanceId: provider.instanceId,
  });
  expect(state.refresh).toHaveBeenCalledExactlyOnceWith({ refreshModels: true });
  using toast = vi.spyOn(toastManager, "add");
  state.refresh.mockResolvedValue(AsyncResult.failure(Cause.interrupt()));
  await act(async () => {
    await check();
  });
  expect(toast).not.toHaveBeenCalled();
  state.refresh.mockResolvedValue(AsyncResult.failure(Cause.fail(new Error("offline"))));
  await act(async () => {
    await check({ quiet: true });
  });
  expect(toast).not.toHaveBeenCalled();
  await act(async () => {
    await check();
  });
  expect(toast).toHaveBeenCalledWith(
    expect.objectContaining({ title: "Could not check provider updates" }),
  );
  await act(() => connected(false));
  expect(updates.candidates).toEqual([]);
  state.update.mockClear();
  state.refresh.mockClear();
  await act(async () => {
    await updates.updateAll();
    await check();
  });
  expect(state.update).not.toHaveBeenCalled();
  expect(state.refresh).not.toHaveBeenCalled();
});
