import type { OrchestrationV2TurnItem } from "@t3tools/contracts";
import { isOrchestrationV2WorkActive } from "@t3tools/contracts";
export type SubagentActivityItem =
  | Pick<Extract<OrchestrationV2TurnItem, { type: "subagent" }>, "type" | "status">
  | { readonly type: Exclude<OrchestrationV2TurnItem["type"], "subagent"> };
export function isLiveSubagentTurnItem<Item extends SubagentActivityItem>(
  item: Item,
): item is Extract<Item, { type: "subagent" }> {
  return item.type === "subagent" && isOrchestrationV2WorkActive(item.status);
}
