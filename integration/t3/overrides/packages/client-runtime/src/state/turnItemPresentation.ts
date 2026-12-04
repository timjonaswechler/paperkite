import type { OrchestrationV2TurnItem, OrchestrationV2Run } from "@t3tools/contracts";
import type { ThreadStructureTurnItem } from "./models.ts";
import * as Core from "../core/turnItemPresentation.ts";
export function turnItemIsWorkspacePreparation(item: OrchestrationV2TurnItem): boolean {
  return Core.turnItemIsWorkspacePreparation(item);
}
export function workspacePreparationRetryRunIds(
  runs: ReadonlyArray<Pick<OrchestrationV2Run, "id" | "status" | "workspacePreparation">>,
  items: ReadonlyArray<ThreadStructureTurnItem>,
): ReadonlySet<OrchestrationV2Run["id"]> {
  return Core.workspacePreparationRetryRunIds(runs, items);
}
