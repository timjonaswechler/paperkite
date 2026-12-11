import type { ThreadShell } from "../../core/models.ts";
import { createThreadInboxHelpers } from "../../core/threadInbox.ts";
export {
  isThreadWorking,
  asLaunchingThread,
  type WorkingThreadInput,
  type InboxThreadInput,
  type WorkingSortInput,
  type TrackedInboxThread,
} from "../../core/threadInbox.ts";
const helpers = createThreadInboxHelpers<Pick<ThreadShell, "id">>({
  keyOf: (thread) => thread.id,
  compareIdentity: (left, right) => left.id.localeCompare(right.id),
});
export const { sortInboxThreadsByReturn, sortWorkingThreadsBySend, createInboxReturnTracker } =
  helpers;
