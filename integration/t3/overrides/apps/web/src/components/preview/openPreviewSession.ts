import type { PreviewAppearancePreference } from "@t3tools/contracts/single-server";
import type { PreviewOpenInput } from "@t3tools/contracts/single-server";
import type { PreviewSessionSnapshot } from "@t3tools/contracts/single-server";
import type { PreviewViewportSetting } from "@t3tools/contracts/single-server";
import type { PreviewZoomFactor } from "@t3tools/contracts/single-server";
import type { ThreadRef } from "@t3tools/contracts/single-server";
import type { AtomCommandResult } from "@t3tools/client-runtime/single-server/state/runtime";
import * as Cause from "effect/Cause";
import { AsyncResult } from "effect/reactivity";
import { resolveBrowserDefaults } from "~/browser/browserDefaults";
import { BrowserSettingsReadError, isBrowserSettingsReadError } from "~/browser/openFileInPreview";
import { applyPreviewServerSnapshot, rememberPreviewUrl } from "~/previewStateStore";
interface OpenPreviewSessionInput<E> {
  openPreview: (input: PreviewOpenInput) => Promise<AtomCommandResult<PreviewSessionSnapshot, E>>;
  threadRef: ThreadRef;
  url?: string;
  viewport?: PreviewViewportSetting;
  profileId?: string;
  zoomFactor?: PreviewZoomFactor;
  colorScheme?: PreviewAppearancePreference;
}
export async function openPreviewSession<E>(
  input: OpenPreviewSessionInput<E>,
): Promise<AtomCommandResult<PreviewSessionSnapshot, E | BrowserSettingsReadError>> {
  // Wait for settings hydration so new tabs cannot retain uncorrected schema defaults.
  const defaults = await resolveBrowserDefaults().catch(
    (cause: unknown) =>
      new BrowserSettingsReadError({
        cause,
      }),
  );
  if (isBrowserSettingsReadError(defaults)) {
    return AsyncResult.failure(Cause.fail(defaults));
  }
  const result = await input.openPreview({
    threadId: input.threadRef.threadId,
    ...(input.url === undefined
      ? {}
      : {
          url: input.url,
        }),
    viewport: input.viewport ?? defaults.viewport,
    profileId: input.profileId ?? defaults.profileId,
    runtime: "server",
    zoomFactor: input.zoomFactor ?? defaults.zoomFactor,
    colorScheme: input.colorScheme ?? defaults.appearance,
  });
  if (result._tag === "Failure") {
    return result;
  }
  const snapshot = result.value;
  applyPreviewServerSnapshot(input.threadRef, snapshot);
  if (input.url !== undefined) {
    rememberPreviewUrl(
      input.threadRef,
      snapshot.navStatus._tag === "Idle" ? input.url : snapshot.navStatus.url,
    );
  }
  return result;
}
