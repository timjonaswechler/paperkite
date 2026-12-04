import type { EnvironmentThreadShell } from "./models.ts";
import { createThreadInboxHelpers } from "../core/threadInbox.ts";
export { isThreadWorking } from "../core/threadInbox.ts";
const helpers = createThreadInboxHelpers<Pick<EnvironmentThreadShell, "environmentId" | "id">>({
  keyOf: (thread) => `${thread.environmentId}:${thread.id}`,
  compareIdentity: (left, right) =>
    left.id.localeCompare(right.id) || left.environmentId.localeCompare(right.environmentId),
});
export const { sortInboxThreadsByReturn, sortWorkingThreadsBySend, createInboxReturnTracker } =
  helpers;
