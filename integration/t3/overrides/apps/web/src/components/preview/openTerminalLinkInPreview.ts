import type { ThreadRef } from "@t3tools/contracts/single-server";
import type { OpenPreviewMutation } from "~/browser/openFileInPreview";
import { isAtomCommandInterrupted } from "@t3tools/client-runtime/single-server/state/runtime";
import * as Schema from "effect/Schema";
import { resolveBrowserDefaults } from "~/browser/browserDefaults";
import { isWebUrl, resolveBrowserLinkTargetPreference } from "~/browser/browserLinkTarget";
import { isPreviewAvailableFor, previewRuntimeFor } from "~/browser/previewRuntime";
import { recordVisitForThread } from "~/browserHistoryStore";
import { applyPreviewServerSnapshot } from "~/previewStateStore";
import { useRightPanelStore } from "~/rightPanelStore";
const terminalLinkErrorContext = {
  threadId: Schema.String,
  targetOrigin: Schema.String,
  cause: Schema.Defect(),
};
export class TerminalLinkPreviewOpenError extends Schema.TaggedError<TerminalLinkPreviewOpenError>()(
  "TerminalLinkPreviewOpenError",
  terminalLinkErrorContext,
) {
  override get message(): string {
    return `Failed to open terminal link ${this.targetOrigin} in preview for thread ${this.threadId}.`;
  }
}
interface OpenTerminalLinkInPreviewInput<E> {
  readonly url: string;
  readonly threadRef: ThreadRef;
  readonly openPreview: OpenPreviewMutation<E>;
  readonly fallbackToBrowser: () => void;
  readonly forceBrowser: boolean;
}
export async function openTerminalLinkInPreview<E>(
  input: OpenTerminalLinkInPreviewInput<E>,
): Promise<void> {
  const supportsPreview =
    !input.forceBrowser &&
    isWebUrl(input.url) &&
    isPreviewAvailableFor() &&
    input.threadRef.threadId.length > 0 &&
    (await resolveBrowserLinkTargetPreference()) === "app";
  if (!supportsPreview) {
    input.fallbackToBrowser();
    return;
  }
  const errorContext = {
    threadId: input.threadRef.threadId,
    targetOrigin: new URL(input.url).origin,
  };
  const defaults = await resolveBrowserDefaults();
  const runtime = previewRuntimeFor();
  const result = await input.openPreview({
    threadId: input.threadRef.threadId,
    url: input.url,
    viewport: defaults.viewport,
    profileId: defaults.profileId,
    ...(runtime === undefined
      ? {}
      : {
          runtime,
          zoomFactor: defaults.zoomFactor,
          colorScheme: defaults.appearance,
        }),
  });
  if (result._tag === "Failure") {
    if (isAtomCommandInterrupted(result)) {
      return;
    }
    console.error(
      new TerminalLinkPreviewOpenError({
        ...errorContext,
        cause: result.cause,
      }),
    );
    input.fallbackToBrowser();
    return;
  }
  recordVisitForThread(input.threadRef, input.url);
  applyPreviewServerSnapshot(input.threadRef, result.value);
  useRightPanelStore.getState().openBrowser(input.threadRef, result.value.tabId);
}
