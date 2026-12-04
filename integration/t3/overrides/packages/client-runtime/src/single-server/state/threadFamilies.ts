import { ORCHESTRATION_V2_WS_METHODS, type ThreadId } from "@t3tools/contracts";
import * as Effect from "effect/Effect";
import { Atom } from "effect/reactivity";
import { createThreadFamilyCore } from "../../core/threadFamilies.ts";
import { ServerConnection } from "../connection.ts";
import { getInitialServerConfig, request } from "../rpc.ts";
import { createQueryAtomFamily } from "./runtime.ts";
import type { ShellState } from "./shell.ts";
export { threadFamilyRead, type ThreadFamilyRead } from "../../core/threadFamilies.ts";
export function createThreadFamilyAtoms<R, E>(
  runtime: Atom.AtomRuntime<ServerConnection | R, E>,
  input: { readonly shellStateValueAtom: Atom.Atom<ShellState> },
) {
  const read = createQueryAtomFamily(runtime, {
    label: "thread-family",
    staleTimeMs: Number.POSITIVE_INFINITY,
    idleTtlMs: 60_000,
    execute: (input: { readonly threadId: ThreadId; readonly generation: number }) =>
      getInitialServerConfig().pipe(
        Effect.flatMap((config) =>
          config.shellThreadFamilies === true
            ? request(ORCHESTRATION_V2_WS_METHODS.getThreadFamily, { threadId: input.threadId })
            : Effect.succeed({ snapshotSequence: 0, threads: [] }),
        ),
      ),
  });
  return createThreadFamilyCore({
    shellStateValueAtom: input.shellStateValueAtom,
    readFamily: (threadId, generation) => read({ threadId, generation }),
  });
}
