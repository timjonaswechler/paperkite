import { useAtomValue } from "@effect/atom-react";
import type { AuthEnvironmentScope } from "@t3tools/contracts/single-server";
import * as Option from "effect/Option";
import { Atom } from "effect/reactivity";
import { serverConnection } from "../connection/catalog";
import { appAtomRegistry } from "../rpc/atomRegistry";

export const serverSession = {
  preparedConnectionValueAtom: serverConnection.preparedValueAtom,
  generationAtom: serverConnection.generationAtom,
  accessStateAtom: Atom.make((get) => {
    const connected = get(serverConnection.stateValueAtom).phase === "connected";
    return { mode: "unsafe-no-auth" as const, connected };
  }),
};
export function useServerScope(_scope: AuthEnvironmentScope): boolean {
  return useAtomValue(serverSession.accessStateAtom, (access) => access.connected);
}
export function readServerScope(_scope: AuthEnvironmentScope): boolean {
  return appAtomRegistry.get(serverSession.accessStateAtom).connected;
}
export function usePreparedConnection() {
  return useAtomValue(serverSession.preparedConnectionValueAtom);
}
export function readPreparedConnection() {
  return Option.getOrNull(appAtomRegistry.get(serverSession.preparedConnectionValueAtom));
}
export function useServerAccessState() {
  const access = useAtomValue(serverSession.accessStateAtom);
  return { data: access, isPending: !access.connected, hasError: false };
}
