import * as Schema from "effect/Schema";
import * as Struct from "effect/Struct";
import * as Native from "../workflow.ts";
import { ThreadRef } from "./references.ts";

export * from "../workflow.ts";

export const WorkflowStep = Native.WorkflowStep.mapFields(Struct.omit(["environmentId"]));
export type WorkflowStep = typeof WorkflowStep.Type;

export const WorkflowQuestion = Native.WorkflowQuestion.mapFields((fields) => ({
  ...fields,
  thread: Schema.NullOr(ThreadRef),
}));
export type WorkflowQuestion = typeof WorkflowQuestion.Type;

export const WorkflowRunsSnapshot = Native.WorkflowRunsSnapshot.mapFields((fields) => ({
  ...fields,
  questions: Schema.Array(WorkflowQuestion),
}));
export type WorkflowRunsSnapshot = typeof WorkflowRunsSnapshot.Type;

export const WorkflowRunDetail = Native.WorkflowRunDetail.mapFields((fields) => ({
  ...fields,
  steps: Schema.Array(WorkflowStep),
}));
export type WorkflowRunDetail = typeof WorkflowRunDetail.Type;
