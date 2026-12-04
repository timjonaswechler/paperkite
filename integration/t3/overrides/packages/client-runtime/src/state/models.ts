import { threadPullRequestsOf } from "../threadPullRequests.ts";
import type * as Core from "../core/models.ts";
import type {
  EnvironmentId,
  OrchestrationProjectShell,
  OrchestrationV2ThreadShell,
  OrchestrationV2ThreadProjection,
} from "@t3tools/contracts";
import {
  presentThreadShell as present,
  type Project,
  type Thread,
  type ThreadShell,
  type PendingSubagentRequest,
} from "../core/models.ts";
export * from "../core/models.ts";
export interface EnvironmentProject extends Project {
  readonly environmentId: EnvironmentId;
}
export interface EnvironmentThread extends Thread<OrchestrationV2ThreadProjection> {
  readonly environmentId: EnvironmentId;
}
export interface EnvironmentThreadStructure {
  readonly environmentId: EnvironmentId;
  readonly projection: ThreadStructure;
}
export interface EnvironmentThreadShell extends ThreadShell {
  readonly environmentId: EnvironmentId;
  readonly source: OrchestrationV2ThreadShell;
  readonly delegatedFrom: OrchestrationV2ThreadShell["delegatedFrom"] | null;
  readonly workflowRun: OrchestrationV2ThreadShell["workflowRun"] | null;
}
export function scopeProject(
  environmentId: EnvironmentId,
  project: OrchestrationProjectShell,
): EnvironmentProject {
  return { ...project, environmentId };
}
export function presentThreadShell(
  environmentId: EnvironmentId,
  thread: OrchestrationV2ThreadShell,
  pending: PendingSubagentRequest | null = null,
): EnvironmentThreadShell {
  return {
    ...present(thread, pending, threadPullRequestsOf(thread)),
    source: thread,
    delegatedFrom: thread.delegatedFrom ?? null,
    workflowRun: thread.workflowRun ?? null,
    environmentId,
  };
}
export type ThreadStructure = Core.ThreadStructure<OrchestrationV2ThreadProjection>;
export type ThreadStructureTurnItem = Core.ThreadStructureTurnItem<
  OrchestrationV2ThreadProjection["turnItems"][number]
>;
export type ThreadStructureVisibleTurnItem =
  Core.ThreadStructureVisibleTurnItem<OrchestrationV2ThreadProjection>;
export type ThreadStructureThread = Core.ThreadStructureThread<OrchestrationV2ThreadProjection>;
