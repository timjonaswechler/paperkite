import type {
  OrchestrationV2Subagent,
  OrchestrationV2ThreadProjection,
} from "@t3tools/contracts/single-server";
import * as Core from "../../core/threadSubagents.ts";
export type ThreadTurnSubagents = Core.ThreadTurnSubagents<OrchestrationV2Subagent>;
export type { SubagentPillSegment } from "../../core/threadSubagents.ts";
export const { deriveThreadTurnSubagents } =
  Core.createThreadSubagents<OrchestrationV2ThreadProjection>();
