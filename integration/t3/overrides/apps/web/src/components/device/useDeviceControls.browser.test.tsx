import {
  EnvironmentAuthorizationError,
  WS_METHODS,
  type DeviceDetail,
  type DeviceSummary,
} from "@t3tools/contracts";
import type { DeviceHubAccess } from "@t3tools/client-runtime/device/hub-access";
import * as Layer from "effect/Layer";
import { RegistryContext } from "@effect/atom-react";
import * as Cause from "effect/Cause";
import * as Effect from "effect/Effect";
import { AtomRegistry } from "effect/reactivity";
import { useEffect } from "react";
import { expect, it, vi } from "vite-plus/test";

import { act } from "../../../test/render";
import { renderWithNetwork as render } from "../../../test/w02NetworkRender";
import { installFakeServer, answerRpc } from "../../../test/fakeServer";

type Result =
  | { _tag: "Success"; value: DeviceDetail }
  | { _tag: "Failure"; cause: Cause.Cause<EnvironmentAuthorizationError> };
const { read, action, subscribe } = vi.hoisted(() => ({
  read: vi.fn<() => Promise<Result>>(),
  action: vi.fn<() => Promise<Result>>(),
  subscribe:
    vi.fn<(_target: unknown, onChange: (app: { id: string } | null) => void) => () => void>(),
}));
// The generated RPC session is synthetic; command schedulers and device atoms are real.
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
vi.mock(import("./deviceHubApi"), async (original) => ({
  ...(await original()),
  subscribeDeviceForeground: subscribe as never,
}));

import { deviceDetailReadAtom } from "~/state/device";
import { serverConnection } from "../../connection/catalog";
import { useDeviceControls, type DeviceControls } from "./useDeviceControls";

const offline = Cause.fail(
  new EnvironmentAuthorizationError({
    requiredScope: "orchestration:read",
    message: "Device offline",
  }),
);
const device: DeviceSummary = {
  hostId: "remote",
  id: "phone",
  name: "Phone",
  platform: "ios",
  version: "iOS",
  booted: true,
  physical: false,
};
const snapshot = (appearance: "light" | "dark"): Result => ({
  _tag: "Success",
  value: {
    hostId: "remote",
    deviceId: "phone",
    settings: { appearance },
    foregroundApp: null,
    readAt: "2026-09-20T00:00:00Z",
  },
});
function deferred() {
  let resolve!: (value: Result) => void;
  const promise = new Promise<Result>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}
let controls: DeviceControls;
function Probe({ visible, access = null }: { visible: boolean; access?: DeviceHubAccess | null }) {
  const next = useDeviceControls({ device, access, visible });
  useEffect(() => {
    controls = next;
  }, [next]);
  return null;
}
async function setup() {
  await using resources = new AsyncDisposableStack();
  resources.use(installFakeServer([], { providers: [] }));
  read.mockReset();
  action.mockReset();
  subscribe.mockReset();
  subscribe.mockReturnValue(() => {});
  read.mockResolvedValue(snapshot("light"));
  // No idle TTL, as in the app: hiding the panel ends its read.
  const registry = AtomRegistry.make();
  resources.defer(() => registry.dispose());
  const send = (call: () => Promise<Result>) =>
    Effect.promise(call).pipe(
      Effect.flatMap((result) =>
        result._tag === "Success" ? Effect.succeed(result.value) : Effect.failCause(result.cause),
      ),
    );
  resources.use(answerRpc(WS_METHODS.deviceDetail, () => send(read)));
  resources.use(answerRpc(WS_METHODS.deviceAction, () => send(action)));
  resources.defer(registry.mount(serverConnection.stateValueAtom));
  await vi.waitFor(() =>
    expect(registry.get(serverConnection.stateValueAtom).phase).toBe("connected"),
  );
  const view = (visible: boolean) => (
    <RegistryContext.Provider value={registry}>
      <Probe visible={visible} />
    </RegistryContext.Provider>
  );
  const readAtom = deviceDetailReadAtom({ hostId: "remote", deviceId: "phone" });
  const hide = async (screen: { rerender: (element: React.ReactElement) => Promise<unknown> }) => {
    await screen.rerender(view(false));
    await vi.waitFor(() => expect(registry.getNodes().has(readAtom)).toBe(false));
  };
  const owned = resources.move();
  return { view, hide, [Symbol.asyncDispose]: () => owned.disposeAsync() };
}

it("serializes rapid actions and retains confirmed settings while pending or after failure", async () => {
  await using fixture = await setup();
  const { view } = fixture;
  await using _screen = await render(view(true));
  await vi.waitFor(() => expect(controls.detail?.settings.appearance).toBe("light"));
  const response = deferred();
  action.mockReturnValueOnce(response.promise);
  let pending!: Promise<boolean>;
  await act(async () => {
    pending = controls.act({ type: "setAppearance", value: "dark" });
    expect(await controls.act({ type: "setAppearance", value: "light" })).toBe(false);
  });
  expect(action).toHaveBeenCalledOnce();
  expect(controls.disabled).toBe(true);
  expect(controls.detail?.settings.appearance).toBe("light");
  await act(async () => {
    response.resolve(snapshot("dark"));
    expect(await pending).toBe(true);
  });
  expect(controls.detail?.settings.appearance).toBe("dark");
  action.mockResolvedValueOnce({ _tag: "Failure", cause: offline });
  await act(async () => {
    expect(await controls.act({ type: "setAppearance", value: "light" })).toBe(false);
  });
  expect(controls.detail?.settings.appearance).toBe("dark");
  expect(controls.error).toBe("Device offline");
  expect(controls.disabled).toBe(false);
});

it("confirms settings again after a command sent before the panel reopened", async () => {
  await using fixture = await setup();
  const { view, hide } = fixture;
  await using screen = await render(view(true));
  await vi.waitFor(() => expect(controls.detail).not.toBeNull());
  const response = deferred();
  action.mockReturnValueOnce(response.promise);
  let pending!: Promise<boolean>;
  await act(async () => {
    pending = controls.act({ type: "setAppearance", value: "dark" });
  });
  await hide(screen);
  read.mockResolvedValueOnce({ _tag: "Failure", cause: offline });
  await screen.rerender(view(true));
  await act(async () => {
    response.resolve(snapshot("dark"));
    await pending;
  });
  await vi.waitFor(() => expect(controls.error).toBe("Device offline"));
  expect(controls.detail).toBeNull();
  expect(controls.disabled).toBe(true);
  await act(async () => controls.act({ type: "setAppearance", value: "light" }));
  expect(action).toHaveBeenCalledOnce();
  await hide(screen);
  await screen.rerender(view(true));
  await vi.waitFor(() => expect(controls.disabled).toBe(false));
  expect(controls.error).toBeNull();
});

it("does not let a read sent before an action overwrite the action's answer", async () => {
  await using fixture = await setup();
  const { view, hide } = fixture;
  await using screen = await render(view(true));
  await vi.waitFor(() => expect(controls.detail).not.toBeNull());
  await hide(screen);
  const refresh = deferred();
  read.mockReturnValueOnce(refresh.promise);
  await screen.rerender(view(true));
  await vi.waitFor(() => expect(read).toHaveBeenCalledTimes(2));
  action.mockResolvedValueOnce(snapshot("dark"));
  let pending!: Promise<boolean>;
  await act(async () => {
    pending = controls.act({ type: "setAppearance", value: "dark" });
  });
  await act(async () => {
    refresh.resolve(snapshot("light"));
    await pending;
  });
  expect(controls.detail?.settings.appearance).toBe("dark");
});
