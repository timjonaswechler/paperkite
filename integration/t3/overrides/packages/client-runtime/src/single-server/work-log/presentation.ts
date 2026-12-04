import type {
  OrchestrationV2TurnItem,
  UserInputAttachmentAnswerPayload,
} from "@t3tools/contracts/single-server";
import * as Core from "../../core/workLogPresentation.ts";
export * from "../../core/workLogPresentation.ts";
export type WorkLogPresentationEntry = Core.WorkLogPresentationEntry<
  OrchestrationV2TurnItem,
  UserInputAttachmentAnswerPayload
>;
export const {
  toolItemForDisplay,
  contextCompactionTokenCounts,
  normalizeCompactToolLabel,
  liveActivityToolStatus,
  genericCommandStatusLabel,
  commandlessCommandLabel,
  resolveWorkEntryToolPresentation,
  workEntryDisplayIndicatesToolFailure,
  workEntryHiddenByToolCallVisibility,
  toolGroupAction,
  workEntryViewedImagePath,
  workEntriesViewedImagePaths,
  resolveViewedImageAsset,
  summarizeToolGroup,
  toolGroupSummaryKind,
  liveThoughtLine,
} = Core.createWorkLogPresentation();
