import { useAtomValue } from "@effect/atom-react";
import { createRpcCommand } from "@t3tools/client-runtime/single-server/state/runtime";
import { createShellAtoms } from "@t3tools/client-runtime/single-server/state/shell";
import { WS_METHODS } from "@t3tools/contracts";
import * as Option from "effect/Option";
import { Atom } from "effect/reactivity";
import { serverConnection } from "../connection/catalog";
import { connectionAtomRuntime } from "../connection/runtime";

export const serverShell = createShellAtoms(connectionAtomRuntime);
export const shellCommands = {
  openInEditor: createRpcCommand(connectionAtomRuntime, {
    label: "shell:open-in-editor",
    tag: WS_METHODS.shellOpenInEditor,
  }),
};
export function useServerShellStatus() {
  return useAtomValue(serverShell.statusAtom);
}
export function useServerShellHasSnapshot() {
  return useAtomValue(serverShell.hasSnapshotAtom);
}
export const serverShellBootstrappedAtom = Atom.make((get) => {
  if (Option.isSome(get(serverShell.stateValueAtom).snapshot)) return true;
  const state = get(serverConnection.stateValueAtom);
  return (
    state.phase === "offline" ||
    state.phase === "blocked" ||
    (state.phase === "retrying" && state.attempt > 2)
  );
});
export const serverProjectSnapshotReadyAtom = Atom.make((get) => {
  const shell = get(serverShell.stateValueAtom);
  return shell.status === "live" && Option.isSome(shell.snapshot);
});
export const serverShellReadyAtom = Atom.make(
  (get) => get(serverProjectSnapshotReadyAtom) || get(serverShellBootstrappedAtom),
);
