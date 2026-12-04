import type { WorkflowStep, WorkflowQuestion } from "@t3tools/contracts";
import { createWorkflowPresentation } from "./core/workflowPresentation.ts";
export const {
  readWorkflowQuestion,
  workflowRunRefreshKey,
  listedWorkflowRuns,
  groupWorkflowRuns,
  allWorkflowRunNodes,
  defaultWorkflowRunId,
  workflowTriggerLine,
  workflowRunLists,
  workflowRunInvolves,
  defaultWorkflowListTab,
  workflowChip,
  workflowRunState,
  workflowRunNow,
  workflowResultLines,
  buildWorkflowTimeline,
  workflowAnswer,
  buildWorkflowFeed,
  workflowPausedBeat,
  workflowFlowFocus,
  workflowAgentSummary,
  workflowSaidStart,
  workflowReferenceIssue,
  workflowReferencePullRequest,
  workflowReferenceLabel,
  workflowStepReferences,
  workflowStepTime,
  workflowOneLine,
} = createWorkflowPresentation<
  WorkflowStep,
  WorkflowQuestion,
  { readonly threadId: string; readonly environmentId: string | null }
>((step) =>
  step.threadId === null ? null : { threadId: step.threadId, environmentId: step.environmentId },
);
export type WorkflowQuestionView = ReturnType<typeof readWorkflowQuestion>;
export type WorkflowRunGroups = ReturnType<typeof groupWorkflowRuns>;
export type WorkflowRunNode = WorkflowRunGroups["needsYou"][number];
export type WorkflowSection = WorkflowRunGroups["workflows"][number];
export type WorkflowTimeline = ReturnType<typeof buildWorkflowTimeline>;
export type WorkflowTimelineRow = WorkflowTimeline["rows"][number];
export type WorkflowBeat = Exclude<WorkflowTimelineRow, { readonly kind: "quick" }>;
export type WorkflowQuickSteps = Extract<WorkflowTimelineRow, { readonly kind: "quick" }>;
export type WorkflowFeedRow = ReturnType<typeof buildWorkflowFeed>[number];
export type WorkflowTogether = Extract<WorkflowFeedRow, { readonly kind: "together" }>;
export type WorkflowListTab = keyof ReturnType<typeof workflowRunLists>;
export type WorkflowRunTone = ReturnType<typeof workflowRunState>["tone"];
