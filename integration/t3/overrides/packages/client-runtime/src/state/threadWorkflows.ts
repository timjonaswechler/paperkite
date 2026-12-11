import type { ThreadStructure } from "./models.ts";
import * as Core from "../core/threadWorkflows.ts";
export type QueuedThreadRun<Projection extends ThreadStructure = ThreadStructure> =
  Core.QueuedThreadRun<Projection>;
export type ThreadQueueWorkflowState<Projection extends ThreadStructure = ThreadStructure> =
  Core.ThreadQueueWorkflowState<Projection>;
export const {
  resolveActiveThreadRun,
  resolveLatestMergeBackRun,
  threadSteersDuringCompaction,
  threadCanSteer,
  threadSupportsProviderHandoff,
  getUserQueuedThreadRuns,
  deriveThreadQueueWorkflowState,
  canForkProjectedAssistantItem,
  canDetachThreadProviderSession,
} = Core.createThreadWorkflows<ThreadStructure>();
