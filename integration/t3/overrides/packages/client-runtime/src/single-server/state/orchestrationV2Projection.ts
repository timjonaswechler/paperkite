import type {
  OrchestrationV2DomainEvent,
  OrchestrationV2ThreadProjection,
} from "@t3tools/contracts/single-server";
import * as Core from "../../core/orchestrationV2Projection.ts";
export { getProjectionArrayReplacementIndex } from "../../core/orchestrationV2Projection.ts";
export type { ApplyOrchestrationV2ProjectionEventOptions } from "../../core/orchestrationV2Projection.ts";
export const applyOrchestrationV2ProjectionEvent = (
  projection: OrchestrationV2ThreadProjection | null,
  event: OrchestrationV2DomainEvent,
  options?: Core.ApplyOrchestrationV2ProjectionEventOptions,
) => Core.applyOrchestrationV2ProjectionEvent(projection, event, options);
