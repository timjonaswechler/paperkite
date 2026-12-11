import {
  ServerConnection,
  type ConnectionState,
} from "@t3tools/client-runtime/single-server/connection";
import { createCommand } from "@t3tools/client-runtime/single-server/state/runtime";
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";
import * as Stream from "effect/Stream";
import * as SubscriptionRef from "effect/SubscriptionRef";
import { AsyncResult, Atom } from "effect/reactivity";
import { ServerMetadata } from "./platform";
import { connectionAtomRuntime } from "./runtime";

const initialState: ConnectionState = {
  desired: true,
  phase: "connecting",
  stage: "preparing",
  network: "unknown",
  attempt: 0,
  generation: 0,
  lastFailure: null,
  retryAt: null,
};
const stateAtom = connectionAtomRuntime.atom(
  Stream.unwrap(
    ServerConnection.pipe(Effect.map((server) => SubscriptionRef.changes(server.state))),
  ),
  { initialValue: initialState },
);
const preparedAtom = connectionAtomRuntime.atom(
  Stream.unwrap(
    ServerConnection.pipe(Effect.map((server) => SubscriptionRef.changes(server.prepared))),
  ),
  { initialValue: Option.none() },
);
const sessionAtom = connectionAtomRuntime.atom(
  Stream.unwrap(
    ServerConnection.pipe(Effect.map((server) => SubscriptionRef.changes(server.session))),
  ),
  { initialValue: Option.none() },
);
const networkStatusAtom = connectionAtomRuntime.atom(
  Stream.unwrap(
    ServerConnection.pipe(Effect.map((server) => SubscriptionRef.changes(server.networkStatus))),
  ),
  { initialValue: "unknown" as const },
);
const descriptorResultAtom = connectionAtomRuntime.atom(
  Stream.unwrap(
    ServerMetadata.pipe(Effect.map((metadata) => SubscriptionRef.changes(metadata.descriptor))),
  ),
  { initialValue: null },
);
const descriptorAtom = Atom.make((get) =>
  AsyncResult.getOrElse(get(descriptorResultAtom), () => null),
);
const stateValueAtom = Atom.make((get) =>
  AsyncResult.getOrElse(get(stateAtom), () => initialState),
);
export const serverConnection = {
  stateAtom,
  stateValueAtom,
  descriptorAtom,
  preparedAtom,
  sessionAtom,
  networkStatusAtom,
  networkStatusValueAtom: Atom.make((get) =>
    AsyncResult.getOrElse(get(networkStatusAtom), () => "unknown" as const),
  ),
  preparedValueAtom: Atom.make((get) =>
    AsyncResult.getOrElse(get(preparedAtom), () => Option.none()),
  ),
  sessionValueAtom: Atom.make((get) =>
    AsyncResult.getOrElse(get(sessionAtom), () => Option.none()),
  ),
  generationAtom: Atom.make((get) => get(stateValueAtom).generation),
  retryNow: createCommand(connectionAtomRuntime, {
    label: "server:retry",
    execute: (_input: void) => Effect.flatMap(ServerConnection, (server) => server.retryNow()),
  }),
  connect: createCommand(connectionAtomRuntime, {
    label: "server:connect",
    execute: (_input: void) => Effect.flatMap(ServerConnection, (server) => server.connect),
  }),
  disconnect: createCommand(connectionAtomRuntime, {
    label: "server:disconnect",
    execute: (_input: void) => Effect.flatMap(ServerConnection, (server) => server.disconnect),
  }),
};
