import type { OrchestrationMessageContext, ThreadId } from "@t3tools/contracts/single-server";
import { resolveUserMessagePresentation as presentation } from "../userMessage.ts";
export { IDLE_COMPACTING_LABELS, IDLE_COMPACTION_TITLES } from "../userMessage.ts";

type ProductMessage = Omit<Parameters<typeof presentation>[0], "context"> & {
  readonly context?: OrchestrationMessageContext | undefined;
  readonly senderThreadId?: ThreadId | undefined;
};
export function resolveUserMessagePresentation(message: ProductMessage) {
  return presentation(message);
}
