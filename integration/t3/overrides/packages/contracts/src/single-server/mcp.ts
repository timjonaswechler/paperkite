import * as Native from "../orchestratorMcp.ts";
import * as Struct from "effect/Struct";
import { strictStruct } from "./strictStruct.ts";
import * as Schema from "effect/Schema";
import { ProjectId } from "../baseSchemas.ts";
import { OrchestrationV2DelegatedFrom } from "./orchestration.ts";
export { McpCapabilityUnavailableError, PreviewAutomationUnavailableError } from "./preview.ts";

export {
  OrchestratorMcpClientRequestId,
  OrchestratorMcpTargetOptions,
  OrchestratorMcpRuntimeMode,
  OrchestratorMcpInteractionMode,
  OrchestratorMcpTaskRole,
  OrchestratorMcpDelegatedTaskStatus,
  OrchestratorMcpTerminalDelegatedTaskStatus,
  ORCHESTRATOR_MCP_RUNNING_TASK_NEXT,
  OrchestratorMcpTaskCancelResult,
  OrchestratorMcpCreatedThreadStatus,
  OrchestratorMcpCreatedThread,
  OrchestratorMcpCreateThreadsResult,
  OrchestratorMcpThreadStatus,
  clampedPositiveInt,
  OrchestratorMcpThreadPullRequest,
  OrchestratorMcpThreadBackgroundTask,
  OrchestratorMcpThreadRun,
  OrchestratorMcpThreadTimelineItem,
  OrchestratorMcpThreadSendResult,
  OrchestratorMcpThreadWaitResult,
  OrchestratorMcpThreadInterruptResult,
  OrchestratorMcpModelOption,
  OrchestratorMcpProviderCapability,
  OrchestratorMcpCapabilitiesResult,
  OrchestratorMcpScheduledTask,
  OrchestratorMcpScheduleTaskResult,
  OrchestratorMcpListScheduledTasksResult,
  OrchestratorMcpRequestSecretResult,
  OrchestratorMcpDeleteScheduledTaskResult,
  OrchestratorMcpFailure,
} from "../orchestratorMcp.ts";

export const OrchestratorMcpTarget = Native.OrchestratorMcpTarget.mapFields((fields) => ({
  ...Struct.omit(fields, ["environmentId"]),
  projectId: Schema.optional(
    ProjectId.annotate({
      description: "Project on this server to run in. Omit to inherit the current project.",
    }),
  ),
})).pipe(strictStruct);
export type OrchestratorMcpTarget = typeof OrchestratorMcpTarget.Type;

export const OrchestratorMcpDelegateTaskInput = Native.OrchestratorMcpDelegateTaskInput.mapFields(
  (fields) => ({
    ...fields,
    target: Schema.optional(
      Schema.Union([OrchestratorMcpTarget, Schema.fromJsonString(OrchestratorMcpTarget)]),
    ),
  }),
).pipe(strictStruct);
export type OrchestratorMcpDelegateTaskInput = typeof OrchestratorMcpDelegateTaskInput.Type;

export const OrchestratorMcpDelegateTaskResult = Native.OrchestratorMcpDelegateTaskResult.mapFields(
  (fields) => ({
    ...Struct.omit(fields, ["remoteChild"]),
  }),
).pipe(strictStruct);
export type OrchestratorMcpDelegateTaskResult = typeof OrchestratorMcpDelegateTaskResult.Type;

export const OrchestratorMcpTaskStatusInput = Native.OrchestratorMcpTaskStatusInput.mapFields(
  (fields) => ({
    ...fields,
  }),
).pipe(strictStruct);
export type OrchestratorMcpTaskStatusInput = typeof OrchestratorMcpTaskStatusInput.Type;

export const OrchestratorMcpTaskCancelInput = Native.OrchestratorMcpTaskCancelInput.mapFields(
  (fields) => ({
    ...fields,
  }),
).pipe(strictStruct);
export type OrchestratorMcpTaskCancelInput = typeof OrchestratorMcpTaskCancelInput.Type;

export const OrchestratorMcpCreateThreadRequest =
  Native.OrchestratorMcpCreateThreadRequest.mapFields((fields) => ({
    ...fields,
    target: Schema.optional(OrchestratorMcpTarget),
  })).pipe(strictStruct);
export type OrchestratorMcpCreateThreadRequest = typeof OrchestratorMcpCreateThreadRequest.Type;

export const OrchestratorMcpCreateThreadsInput = Native.OrchestratorMcpCreateThreadsInput.mapFields(
  (fields) => ({
    ...fields,
    threads: Schema.Array(OrchestratorMcpCreateThreadRequest).check(
      Schema.isMinLength(1),
      Schema.isMaxLength(20),
    ),
  }),
).pipe(strictStruct);
export type OrchestratorMcpCreateThreadsInput = typeof OrchestratorMcpCreateThreadsInput.Type;

export const OrchestratorMcpThreadListInput = Native.OrchestratorMcpThreadListInput.mapFields(
  (fields) => ({
    ...Struct.omit(fields, ["environmentId"]),
  }),
).pipe(strictStruct);
export type OrchestratorMcpThreadListInput = typeof OrchestratorMcpThreadListInput.Type;

export const OrchestratorMcpThreadListItem = Native.OrchestratorMcpThreadListItem.mapFields(
  (fields) => ({
    ...fields,
    delegatedFrom: Schema.optional(OrchestrationV2DelegatedFrom),
  }),
).pipe(strictStruct);
export type OrchestratorMcpThreadListItem = typeof OrchestratorMcpThreadListItem.Type;

export const OrchestratorMcpThreadListResult = Native.OrchestratorMcpThreadListResult.mapFields(
  (fields) => ({
    ...fields,
    threads: Schema.Array(OrchestratorMcpThreadListItem),
  }),
).pipe(strictStruct);
export type OrchestratorMcpThreadListResult = typeof OrchestratorMcpThreadListResult.Type;

export const OrchestratorMcpThreadReadInput = Native.OrchestratorMcpThreadReadInput.mapFields(
  (fields) => ({
    ...Struct.omit(fields, ["environmentId"]),
  }),
).pipe(strictStruct);
export type OrchestratorMcpThreadReadInput = typeof OrchestratorMcpThreadReadInput.Type;

export const OrchestratorMcpThreadDetail = Native.OrchestratorMcpThreadDetail.mapFields(
  (fields) => ({
    ...fields,
    delegatedFrom: Schema.optional(OrchestrationV2DelegatedFrom),
  }),
).pipe(strictStruct);
export type OrchestratorMcpThreadDetail = typeof OrchestratorMcpThreadDetail.Type;

export const OrchestratorMcpThreadReadResult = Native.OrchestratorMcpThreadReadResult.mapFields(
  (fields) => ({
    ...fields,
    thread: OrchestratorMcpThreadDetail,
  }),
).pipe(strictStruct);
export type OrchestratorMcpThreadReadResult = typeof OrchestratorMcpThreadReadResult.Type;

export const OrchestratorMcpThreadSendInput = Native.OrchestratorMcpThreadSendInput.mapFields(
  (fields) => ({
    ...Struct.omit(fields, ["environmentId"]),
  }),
).pipe(strictStruct);
export type OrchestratorMcpThreadSendInput = typeof OrchestratorMcpThreadSendInput.Type;

export const OrchestratorMcpThreadWaitInput = Native.OrchestratorMcpThreadWaitInput.mapFields(
  (fields) => ({
    ...Struct.omit(fields, ["environmentId"]),
  }),
).pipe(strictStruct);
export type OrchestratorMcpThreadWaitInput = typeof OrchestratorMcpThreadWaitInput.Type;

export const OrchestratorMcpThreadInterruptInput =
  Native.OrchestratorMcpThreadInterruptInput.mapFields((fields) => ({
    ...Struct.omit(fields, ["environmentId"]),
  })).pipe(strictStruct);
export type OrchestratorMcpThreadInterruptInput = typeof OrchestratorMcpThreadInterruptInput.Type;

export const OrchestratorMcpCapabilitiesInput = Native.OrchestratorMcpCapabilitiesInput.mapFields(
  (fields) => ({
    ...Struct.omit(fields, ["environmentId"]),
  }),
).pipe(strictStruct);
export type OrchestratorMcpCapabilitiesInput = typeof OrchestratorMcpCapabilitiesInput.Type;

export const OrchestratorMcpScheduleTaskInput = Native.OrchestratorMcpScheduleTaskInput.mapFields(
  (fields) => ({
    ...Struct.omit(fields, ["environmentId"]),
  }),
).pipe(strictStruct);
export type OrchestratorMcpScheduleTaskInput = typeof OrchestratorMcpScheduleTaskInput.Type;

export const OrchestratorMcpSaveScheduledTaskInput =
  Native.OrchestratorMcpSaveScheduledTaskInput.mapFields((fields) => ({
    ...Struct.omit(fields, ["environmentId"]),
  })).pipe(strictStruct);
export type OrchestratorMcpSaveScheduledTaskInput =
  typeof OrchestratorMcpSaveScheduledTaskInput.Type;

export const OrchestratorMcpListScheduledTasksInput =
  Native.OrchestratorMcpListScheduledTasksInput.mapFields((fields) => ({
    ...Struct.omit(fields, ["environmentId"]),
  })).pipe(strictStruct);
export type OrchestratorMcpListScheduledTasksInput =
  typeof OrchestratorMcpListScheduledTasksInput.Type;

export const OrchestratorMcpUpdateScheduledTaskInput =
  Native.OrchestratorMcpUpdateScheduledTaskInput.mapFields((fields) => ({
    ...Struct.omit(fields, ["environmentId"]),
  })).pipe(strictStruct);
export type OrchestratorMcpUpdateScheduledTaskInput =
  typeof OrchestratorMcpUpdateScheduledTaskInput.Type;

export const OrchestratorMcpRequestSecretInput = Native.OrchestratorMcpRequestSecretInput.mapFields(
  (fields) => ({
    ...fields,
  }),
).pipe(strictStruct);
export type OrchestratorMcpRequestSecretInput = typeof OrchestratorMcpRequestSecretInput.Type;

export const OrchestratorMcpDeleteScheduledTaskInput =
  Native.OrchestratorMcpDeleteScheduledTaskInput.mapFields((fields) => ({
    ...Struct.omit(fields, ["environmentId"]),
  })).pipe(strictStruct);
export type OrchestratorMcpDeleteScheduledTaskInput =
  typeof OrchestratorMcpDeleteScheduledTaskInput.Type;

export const OrchestratorMcpDelegateTaskTarget = OrchestratorMcpTarget;
export type OrchestratorMcpDelegateTaskTarget = typeof OrchestratorMcpDelegateTaskTarget.Type;
