import type { OrchestrationV2ThreadProjection } from "@t3tools/contracts";
import { mergeOlderHistoryIntoProjection as merge } from "../core/threadHistoryMerge.ts";
export * from "../core/threadHistoryMerge.ts";
export function mergeOlderHistoryIntoProjection(
  projection: OrchestrationV2ThreadProjection,
  olderItems: OrchestrationV2ThreadProjection["visibleTurnItems"],
  work?: { readonly anchorId: string; readonly nextCursor: string | null },
): OrchestrationV2ThreadProjection {
  return merge(projection, olderItems, work);
}
