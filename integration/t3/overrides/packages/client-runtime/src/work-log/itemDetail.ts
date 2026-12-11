import type { OrchestrationV2TurnItem } from "@t3tools/contracts";
import {
  turnItemDetailRevision as detailRevision,
  turnItemOutputText as outputText,
  turnItemOutputImages as outputImages,
} from "../core/workLogItemDetail.ts";
export { isJsonToolText } from "../core/workLogItemDetail.ts";
export function turnItemDetailRevision(
  item: OrchestrationV2TurnItem,
): ReturnType<typeof detailRevision> {
  return detailRevision(item);
}
export function turnItemOutputText(item: OrchestrationV2TurnItem): ReturnType<typeof outputText> {
  return outputText(item);
}
export function turnItemOutputImages(
  item: OrchestrationV2TurnItem,
): ReturnType<typeof outputImages> {
  return outputImages(item);
}
