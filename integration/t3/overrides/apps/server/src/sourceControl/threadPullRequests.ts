import type { ThreadPullRequestLink } from "@t3tools/contracts";
import { makeThreadPullRequests } from "@t3tools/source-control-core/shared/threadPullRequests";

import { sourceControlDefinitions } from "./sourceControlDefinitions.ts";

export { visibleThreadPullRequests } from "@t3tools/shared/threadPullRequests";

export const {
  normalizeThreadPullRequestKey,
  legacyThreadPullRequestKey,
  threadPullRequestKeysEqual,
  threadPullRequestKeyOf,
  threadPullRequestsOf,
} = makeThreadPullRequests(sourceControlDefinitions);

// This pure integration preserves the caller's thread shape; the native factory's full DTO
// parameter would otherwise force product context and provenance back through native identities.
export function applyThreadPullRequestLinkUpdate<
  T extends Parameters<typeof threadPullRequestsOf>[0],
>(
  thread: T,
  updated: ThreadPullRequestLink,
): Omit<T, "pullRequests"> & { readonly pullRequests: ReadonlyArray<ThreadPullRequestLink> } {
  return {
    ...thread,
    pullRequests: threadPullRequestsOf(thread).map((link) =>
      threadPullRequestKeysEqual(link, updated) ? updated : link,
    ),
  };
}
