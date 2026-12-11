import type { OrchestrationV2ThreadProjection } from "@t3tools/contracts/single-server";
import type * as Core from "../../core/models.ts";
export * from "../../core/models.ts";
export type Thread = Core.Thread<OrchestrationV2ThreadProjection>;
export type ThreadStructureModel = Core.ThreadStructureModel<OrchestrationV2ThreadProjection>;
export type ThreadStructure = Core.ThreadStructure<OrchestrationV2ThreadProjection>;
export type ThreadStructureTurnItem = Core.ThreadStructureTurnItem<
  OrchestrationV2ThreadProjection["turnItems"][number]
>;
export type ThreadStructureVisibleTurnItem =
  Core.ThreadStructureVisibleTurnItem<OrchestrationV2ThreadProjection>;
export type ThreadStructureThread = Core.ThreadStructureThread<OrchestrationV2ThreadProjection>;
