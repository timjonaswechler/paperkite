import { Atom } from "effect/reactivity";
import { serverConnection } from "../connection/catalog";
import { serverConfigAtom } from "./server";

export const serverPresentationAtom = Atom.make((get) => {
  const connection = get(serverConnection.stateValueAtom);
  const serverConfig = get(serverConfigAtom);
  return {
    connection,
    serverConfig,
    label:
      serverConfig?.environment.label ??
      get(serverConnection.descriptorAtom)?.label ??
      window.location.host,
    displayUrl: window.location.origin,
    environment: serverConfig?.environment ?? get(serverConnection.descriptorAtom),
  };
});
export const serverUnreachableAtom = Atom.make((get) => {
  const state = get(serverConnection.stateValueAtom);
  return (
    state.phase === "offline" ||
    state.phase === "blocked" ||
    (state.phase === "retrying" && state.attempt > 2)
  );
});
