import { useAtomValue } from "@effect/atom-react";
import { createRpcQueryAtomFamily } from "@t3tools/client-runtime/single-server/state/runtime";
import { WS_METHODS } from "@t3tools/contracts/single-server";
import { msg } from "gt-react";
import { serverConnection } from "../connection/catalog";
import { connectionAtomRuntime } from "../connection/runtime";
import { m, type MessageResolver } from "../i18n/messages";

export const filesystem = {
  getMetadata: createRpcQueryAtomFamily(connectionAtomRuntime, {
    label: "filesystem:metadata",
    tag: WS_METHODS.filesystemGetMetadata,
  }),
  browse: createRpcQueryAtomFamily(connectionAtomRuntime, {
    label: "filesystem:browse",
    tag: WS_METHODS.filesystemBrowse,
    staleTimeMs: 0,
    idleTtlMs: 5000,
  }),
};
export function useFilesystemReadAccess(resolve: MessageResolver = m) {
  const state = useAtomValue(serverConnection.stateValueAtom);
  const pending =
    state.phase === "available" ||
    state.phase === "connecting" ||
    (state.phase === "retrying" && state.attempt <= 2);
  return {
    canReadFiles: state.phase === "connected",
    isPending: pending,
    error:
      state.phase === "connected" || pending ? null : resolve(msg("The server is not connected.")),
  };
}
