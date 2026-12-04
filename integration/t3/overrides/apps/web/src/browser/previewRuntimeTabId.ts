import type { ThreadRef } from "@t3tools/contracts/single-server";

/** Runtime ids distinguish threads and server restarts; server tab ids are process-local. */
export function previewRuntimeTabId(
  threadRef: ThreadRef,
  serverEpoch: string | null,
  tabId: string,
): string {
  return JSON.stringify([threadRef.threadId, serverEpoch, tabId]);
}
