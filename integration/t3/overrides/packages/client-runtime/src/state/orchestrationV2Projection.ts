import type {
  OrchestrationV2ThreadProjection,
  OrchestrationV2DomainEvent,
} from "@t3tools/contracts";
import { applyThreadPullRequestLinkUpdate } from "../threadPullRequests.ts";
import * as Core from "../core/orchestrationV2Projection.ts";
export { getProjectionArrayReplacementIndex } from "../core/orchestrationV2Projection.ts";
export type { ApplyOrchestrationV2ProjectionEventOptions } from "../core/orchestrationV2Projection.ts";
export function applyOrchestrationV2ProjectionEvent(
  projection: OrchestrationV2ThreadProjection | null,
  event: OrchestrationV2DomainEvent,
  options?: Core.ApplyOrchestrationV2ProjectionEventOptions,
) {
  if (
    projection !== null &&
    event.threadId === projection.thread.id &&
    event.type === "thread.pull-request-link-updated"
  ) {
    return {
      ...projection,
      updatedAt: event.occurredAt,
      thread: applyThreadPullRequestLinkUpdate(projection.thread, event.payload),
    };
  }
  return Core.applyOrchestrationV2ProjectionEvent(projection, event, options);
}
