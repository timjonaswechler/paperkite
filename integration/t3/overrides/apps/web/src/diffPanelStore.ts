import type { ThreadStructureVisibleTurnItem } from "@t3tools/client-runtime/single-server/state/models";
import { turnItemDetailRevision } from "@t3tools/client-runtime/single-server/work-log/item-detail";
import type { ThreadId, TurnItemId } from "@t3tools/contracts/single-server";

export interface ToolCallDiffTarget {
  readonly threadId: ThreadId;
  readonly itemId: TurnItemId;
  readonly revision: string;
}

export function resolveToolCallDiffTarget(
  target: ToolCallDiffTarget,
  items: ReadonlyArray<ThreadStructureVisibleTurnItem>,
): ToolCallDiffTarget {
  const row = items.find(
    (row) => row.sourceThreadId === target.threadId && row.sourceItemId === target.itemId,
  );
  if (row?.item.type !== "file_change") return target;
  const revision = turnItemDetailRevision(row.item);
  return revision === target.revision ? target : { ...target, revision };
}
