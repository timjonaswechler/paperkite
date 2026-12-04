import {
  createRpcCommand,
  createRpcQueryAtomFamily,
} from "@t3tools/client-runtime/single-server/state/runtime";
import { WS_METHODS } from "@t3tools/contracts/single-server";

import { connectionAtomRuntime } from "../connection/runtime";

export const agentSessionScan = createRpcQueryAtomFamily(connectionAtomRuntime, {
  label: "server-data:agent-sessions:scan",
  tag: WS_METHODS.agentSessionsScan,
  staleTimeMs: 30_000,
  idleTtlMs: 5 * 60_000,
});

export const agentSessionImport = createRpcCommand(connectionAtomRuntime, {
  label: "server-data:agent-sessions:import",
  tag: WS_METHODS.agentSessionsImport,
});
