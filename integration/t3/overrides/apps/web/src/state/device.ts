import {
  createAtomCommandScheduler,
  createRpcCommand,
  createRpcQueryAtomFamily,
  createRpcSubscriptionAtomFamily,
} from "@t3tools/client-runtime/single-server/state/runtime";
import { WS_METHODS } from "@t3tools/contracts/single-server";
import { connectionAtomRuntime } from "../connection/runtime";
const scheduler = createAtomCommandScheduler();
const concurrency = { mode: "serial" as const, key: () => "device" };
const openConcurrency = {
  mode: "serial" as const,
  key: (input: { threadId: string; hostId?: string | undefined; deviceId: string }) =>
    JSON.stringify(["open", input.threadId, input.hostId ?? null, input.deviceId]),
};
export const device = {
  state: createRpcSubscriptionAtomFamily(connectionAtomRuntime, {
    label: "server-data:device:state",
    tag: WS_METHODS.subscribeDeviceState,
  }),
  configure: createRpcCommand(connectionAtomRuntime, {
    label: "server-data:device:configure",
    tag: WS_METHODS.deviceConfigure,
    scheduler,
    concurrency,
  }),
  testHost: createRpcCommand(connectionAtomRuntime, {
    label: "server-data:device:test-host",
    tag: WS_METHODS.deviceTestHost,
  }),
  easAccount: createRpcCommand(connectionAtomRuntime, {
    label: "server-data:device:eas-account",
    tag: WS_METHODS.deviceEasAccount,
  }),
  list: createRpcCommand(connectionAtomRuntime, {
    label: "server-data:device:list",
    tag: WS_METHODS.deviceList,
    scheduler,
    concurrency,
  }),
  open: createRpcCommand(connectionAtomRuntime, {
    label: "server-data:device:open",
    tag: WS_METHODS.deviceOpen,
    scheduler,
    concurrency: openConcurrency,
  }),
  close: createRpcCommand(connectionAtomRuntime, {
    label: "server-data:device:close",
    tag: WS_METHODS.deviceClose,
    scheduler,
    concurrency,
  }),
  shutdown: createRpcCommand(connectionAtomRuntime, {
    label: "server-data:device:shutdown",
    tag: WS_METHODS.deviceShutdown,
    scheduler,
    concurrency,
  }),
  detail: createRpcCommand(connectionAtomRuntime, {
    label: "server-data:device:detail",
    tag: WS_METHODS.deviceDetail,
    scheduler,
    concurrency,
  }),
  action: createRpcCommand(connectionAtomRuntime, {
    label: "server-data:device:action",
    tag: WS_METHODS.deviceAction,
    scheduler,
    concurrency,
  }),
};

import { useAtomValue } from "@effect/atom-react";
import { type DeviceDetail, type DeviceServiceState } from "@t3tools/contracts";
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";
import { AsyncResult, Atom } from "effect/reactivity";
import { appAtomRegistry } from "../rpc/atomRegistry";
import { formatServerQueryError, useServerQuery } from "./query";
import { serverSession } from "./session";
const EMPTY_DEVICE_STATE: DeviceServiceState = {
  hosts: [],
  hostStatus: "disabled",
  hostStatuses: {},
  devices: [],
  sessions: [],
  onboardingCompleted: false,
  agentAccessEnabled: false,
  hubBasePath: "/api/device-hub",
  revision: 0,
};
export function useDeviceState() {
  const query = useServerQuery(device.state({}));
  return {
    state: query.data ?? EMPTY_DEVICE_STATE,
    loaded: query.data !== null,
    error: query.error,
    refresh: query.refresh,
  };
}
export interface DeviceHubAccess {
  readonly httpBase: string;
  readonly wsBase: string;
  readonly query: Readonly<Record<string, string>>;
  readonly credentials: false;
}
const accessAtom = Atom.make((get): DeviceHubAccess | null => {
  const prepared = Option.getOrNull(get(serverSession.preparedConnectionValueAtom));
  if (prepared === null) return null;
  const httpBase = new URL(EMPTY_DEVICE_STATE.hubBasePath, prepared.httpUrl).href;
  return { httpBase, wsBase: httpBase.replace(/^http/, "ws"), query: {}, credentials: false };
});
export function useDeviceHubAccess(hostId = "local"): DeviceHubAccess | null {
  const access = useAtomValue(accessAtom);
  return access === null ? null : { ...access, query: { ...access.query, hostId } };
}
export function refreshDeviceHubAccess(): void {
  appAtomRegistry.refresh(accessAtom);
}
export async function renewDeviceHubAccess(hostId = "local"): Promise<DeviceHubAccess | null> {
  appAtomRegistry.refresh(accessAtom);
  const access = appAtomRegistry.get(accessAtom);
  return access === null ? null : { ...access, query: { ...access.query, hostId } };
}
export interface DeviceDetailKey {
  readonly hostId: string;
  readonly deviceId: string;
}

export interface DeviceDetailView {
  /** Settings the host last confirmed, by a read or by an action's answer. */
  readonly detail: DeviceDetail | null;
  readonly error: string | null;
}

export const deviceDetailAtom = Atom.family((key: DeviceDetailKey) =>
  Atom.make<DeviceDetailView>({ detail: null, error: null }).pipe(
    Atom.withLabel(`device-detail:${key.hostId}:${key.deviceId}`),
  ),
);

/**
 * Reads a device's settings into its detail view while mounted. Reads and
 * actions share one serial lane per environment, so a read never answers
 * before an action that was sent ahead of it.
 */
export const deviceDetailReadAtom = Atom.family((key: DeviceDetailKey) =>
  Atom.make((get) =>
    device.detail
      .run(get.registry, {
        hostId: key.hostId,
        deviceId: key.deviceId,
      })
      .pipe(
        Effect.matchCause({
          onSuccess: (detail) => get.set(deviceDetailAtom(key), { detail, error: null }),
          onFailure: (cause) =>
            get.set(deviceDetailAtom(key), {
              detail: null,
              error: formatServerQueryError(cause),
            }),
        }),
      ),
  ).pipe(Atom.withLabel(`device-detail-read:${key.hostId}:${key.deviceId}`)),
);

/**
 * Probes the environment's device hosts while mounted. Remote hosts report
 * their platforms only after a probe. Probing never installs or starts helpers.
 */
export const deviceHostProbeAtom = Atom.make((get) =>
  device.list.run(get.registry, {}).pipe(Effect.ignore),
).pipe(Atom.withLabel("device-host-probe"));

export const NO_DEVICE_PROBE_ATOM = Atom.make(AsyncResult.initial<void, never>()).pipe(
  Atom.withLabel("device-host-probe:none"),
);

/**
 * The Expo account an Expo host editor shows as it opens, for the saved
 * credential. Each open checks again; edits and manual checks use the command.
 */
export const deviceEasAccountCheck = createRpcQueryAtomFamily(connectionAtomRuntime, {
  label: "server-data:device:eas-account-check",
  tag: WS_METHODS.deviceEasAccount,
  staleTimeMs: 0,
  idleTtlMs: 0,
});

/** Who a Simlock token is, checked as the host editor's URL and token fields change. */
export const deviceSimlockIdentityCheck = createRpcQueryAtomFamily(connectionAtomRuntime, {
  label: "server-data:device:simlock-identity-check",
  tag: WS_METHODS.deviceSimlockIdentity,
  staleTimeMs: 0,
  idleTtlMs: 0,
});
