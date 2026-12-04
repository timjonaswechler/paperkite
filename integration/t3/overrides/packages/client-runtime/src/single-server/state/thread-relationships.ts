import type { OrchestrationV2ThreadShell } from "@t3tools/contracts/single-server";
import * as Core from "../../core/threadRelationships.ts";
import type { ThreadStructure } from "./models.ts";
export * from "../../core/threadRelationships.ts";
export type ThreadRelationshipNode = Core.ThreadRelationshipNode<OrchestrationV2ThreadShell>;
export type ThreadRelationshipGraph = Core.ThreadRelationshipGraph<OrchestrationV2ThreadShell>;

export function deriveThreadRelationshipGraph(input: {
  readonly threads: ReadonlyArray<OrchestrationV2ThreadShell>;
  readonly projection: ThreadStructure | null;
}): ThreadRelationshipGraph {
  return Core.deriveThreadRelationshipGraph(input);
}
