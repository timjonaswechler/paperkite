import type { AtomCommandResult } from "@t3tools/client-runtime/single-server/state/runtime";
import type { PreviewCloseInput } from "@t3tools/contracts/single-server";
import type { PreviewSessionSnapshot } from "@t3tools/contracts/single-server";
import type { ThreadRef } from "@t3tools/contracts/single-server";
import { rendersServerTabNatively } from "~/browser/previewRuntime";
import { useClosedViewStore } from "~/closedViewStore";
import { beginPreviewSessionClose, cancelPreviewSessionClose } from "~/previewStateStore";
interface ClosePreviewSessionInput<E> {
  readonly closePreview: (input: PreviewCloseInput) => Promise<AtomCommandResult<void, E>>;
  readonly snapshot: PreviewSessionSnapshot | null;
  readonly tabId: string;
  readonly threadRef: ThreadRef;
}
export async function closePreviewSession<E>(
  input: ClosePreviewSessionInput<E>,
): Promise<AtomCommandResult<void, E>> {
  // Unmounting a webview destroys its page, so a tab this window renders stays mounted until the
  // server has unloaded it.
  const keepMounted = rendersServerTabNatively(input.snapshot);
  if (!keepMounted) beginPreviewSessionClose(input.threadRef, input.tabId);
  const result = await input.closePreview({
    threadId: input.threadRef.threadId,
    tabId: input.tabId,
  });
  if (result._tag === "Failure") {
    cancelPreviewSessionClose(input.threadRef, input.snapshot, input.tabId);
    return result;
  }
  if (keepMounted) beginPreviewSessionClose(input.threadRef, input.tabId);
  if (input.snapshot) {
    useClosedViewStore.getState().remember({
      kind: "browser",
      threadRef: input.threadRef,
      snapshot: input.snapshot,
    });
  }
  return result;
}
