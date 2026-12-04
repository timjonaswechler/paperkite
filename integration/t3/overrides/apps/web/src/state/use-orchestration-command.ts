import type {
  AtomCommand,
  AtomCommandOptions,
} from "@t3tools/client-runtime/single-server/state/runtime";
import { useAtomCommand } from "./use-atom-command";

export function useOrchestrationCommand<W, A, E>(
  command: AtomCommand<W, A, E>,
  options?: string | AtomCommandOptions,
) {
  return useAtomCommand(command, options);
}
