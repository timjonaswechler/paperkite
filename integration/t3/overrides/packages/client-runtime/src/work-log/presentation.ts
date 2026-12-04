import type { OrchestrationV2TurnItem, UserInputAttachmentAnswerPayload } from "@t3tools/contracts";
import { sourceControlClients } from "../sourceControlClients.ts";
import * as Core from "../core/workLogPresentation.ts";
export * from "../core/workLogPresentation.ts";
export type WorkLogPresentationEntry = Core.WorkLogPresentationEntry<
  OrchestrationV2TurnItem,
  UserInputAttachmentAnswerPayload
>;
const api = Core.createWorkLogPresentation((url) => {
  const target = url === undefined ? null : sourceControlClients.parseChangeRequestUrl(url);
  const { shortLabel } = (target?.definition ?? sourceControlClients.get(undefined)).changeRequest;
  return { shortLabel, ...(target === null ? {} : { number: target.link.number }) };
});
export const {
  contextCompactionLabel,
  resolveWorkEntryToolPresentation,
  workEntryIndicatesToolFailure,
  workEntryDisplayIndicatesToolFailure,
  toolGroupAction,
} = api;
export function toolItemForDisplay(item: OrchestrationV2TurnItem): OrchestrationV2TurnItem {
  return api.toolItemForDisplay(item);
}
