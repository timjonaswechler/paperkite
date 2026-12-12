import {
  PROVIDER_SEND_TURN_MAX_ATTACHMENTS,
  PROVIDER_SEND_TURN_MAX_IMAGE_BYTES,
} from "@t3tools/contracts/single-server";
import type { DesktopBridge, DesktopPendingSnapShot } from "@t3tools/contracts";
import { type ThreadRef } from "@t3tools/contracts/single-server";
import { msg } from "gt-react";
import { m } from "../../i18n/messages";
import {
  type DraftId,
  useComposerDraftStore,
  type ComposerImageAttachment,
  type PersistedComposerImageAttachment,
} from "../../composerDraftStore";
import { readThreadShell } from "../../state/entities";
import {
  beginSnapShotAnimation,
  dismissAllSnapShotAnimations,
  dismissSnapShotAnimation,
  finishSnapShotAnimation,
  getPendingSnapShotAnimations,
  updateSnapShotAnimationSource,
  waitForSnapShotAnimationDestination,
} from "../../lib/snapShotAnimation";
import { resizeSnapShotSource } from "../../lib/snapShotSource";
import { dispatchSnapShotComposerFocus } from "../../lib/desktopSnapShot";
import {
  countQuestionRequestAttachments,
  openQuestionAttachmentDraft,
} from "../../questionAttachments";
import { readComposerImageBytes } from "../chat/composerAttachmentFiles";
type CaptureTarget = DraftId | ThreadRef;
export function resolveExistingSnapShotTarget(
  target: CaptureTarget,
  routeThreadRef: ThreadRef | null,
): CaptureTarget | null {
  const store = useComposerDraftStore.getState();
  if (typeof target === "string") {
    const draftSession = store.getDraftSession(target);
    if (draftSession?.promotedTo) return draftSession.promotedTo;
    return draftSession ? target : null;
  }
  const targetIsCurrentRoute =
    routeThreadRef !== null && routeThreadRef.threadId === target.threadId;
  return targetIsCurrentRoute ||
    store.getDraftSessionByRef(target) !== null ||
    readThreadShell(target) !== null
    ? target
    : null;
}

// Pin absence too: a later question must never claim an earlier capture.
export function resolveSnapShotAttachmentTarget(
  pins: Map<string, DraftId | null>,
  id: string,
  target: CaptureTarget,
): CaptureTarget {
  const open = typeof target === "string" ? null : openQuestionAttachmentDraft(target);
  if (!pins.has(id)) pins.set(id, open?.draftId ?? null);
  const pinned = pins.get(id);
  return pinned && pinned === open?.draftId ? pinned : target;
}
const NEXT_PAINT_FALLBACK_MS = 100;
export async function beginSnapShotAnimationWhenReady(
  id: string,
  target: Promise<CaptureTarget | null>,
  pendingStarts: Set<string>,
): Promise<void> {
  pendingStarts.add(id);
  try {
    const resolvedTarget = await target;
    if (pendingStarts.delete(id) && resolvedTarget) {
      beginSnapShotAnimation(id, resolvedTarget);
    }
  } finally {
    pendingStarts.delete(id);
  }
}
export function dismissFailedSnapShot(
  id: string | undefined,
  soundedIds: Set<string>,
  pendingStarts: Set<string>,
): void {
  if (id) {
    pendingStarts.delete(id);
    soundedIds.delete(id);
    void dismissSnapShotAnimation(id);
  } else {
    pendingStarts.clear();
    soundedIds.clear();
    dismissAllSnapShotAnimations();
  }
}
export function resolveSnapShotDeliveryTarget(
  targets: Map<string, Promise<CaptureTarget | null>>,
  id: string,
  resolveTarget: () => Promise<CaptureTarget | null>,
): Promise<CaptureTarget | null> {
  const existing = targets.get(id);
  if (existing) return existing;
  const target = resolveTarget().catch(() => null);
  targets.set(id, target);
  void target.then((resolved) => {
    if (!resolved && targets.get(id) === target) targets.delete(id);
  });
  return target;
}
async function afterNextPaint(): Promise<void> {
  await new Promise<void>((resolve) => {
    const fallback = window.setTimeout(resolve, NEXT_PAINT_FALLBACK_MS);
    requestAnimationFrame(() => {
      requestAnimationFrame(() => {
        window.clearTimeout(fallback);
        resolve();
      });
    });
  });
}
export async function deliverSnapShot(
  bridge: DesktopBridge,
  item: DesktopPendingSnapShot,
  resolveTarget: () => CaptureTarget,
): Promise<void> {
  const store = useComposerDraftStore.getState();
  updateSnapShotAnimationSource(item.id, item.source);
  const capture = await bridge.readSnapShot(item.id);
  const { compressImageToByteLimit, dataUrlToFile, readFileAsDataUrl } =
    await import("../../lib/imageCompression");
  const original = dataUrlToFile(capture.dataUrl, capture.name, capture.mimeType);
  const compressed = await compressImageToByteLimit(original, PROVIDER_SEND_TURN_MAX_IMAGE_BYTES);
  if (!compressed.ok) {
    finishSnapShotAnimation(item.id);
    throw new Error(m(msg("The captured window is too large to attach.")));
  }
  const file = compressed.file;
  await readComposerImageBytes(file);
  const source = resizeSnapShotSource(capture.source, compressed.imageSize);
  const dataUrl = compressed.recompressed ? await readFileAsDataUrl(file) : capture.dataUrl;
  const target = resolveTarget();
  const existingImage = store.getComposerDraft(target)?.images.find(({ id }) => id === capture.id);
  const image: ComposerImageAttachment = existingImage ?? {
    type: "image",
    id: capture.id,
    name: file.name,
    mimeType: file.type,
    sizeBytes: file.size,
    previewUrl: dataUrl,
    file,
    source,
  };
  if (!existingImage) {
    const questionAttachmentCount =
      typeof target === "string" ? countQuestionRequestAttachments(target) : null;
    // Only question drafts may bypass addImage's thread-session gate.
    const added =
      questionAttachmentCount === null
        ? store.addImage(target, image)
        : questionAttachmentCount < PROVIDER_SEND_TURN_MAX_ATTACHMENTS &&
          store.addImages(target, [image]).includes(capture.id);
    if (!added) throw new Error(m(msg("Remove an attachment, then try this capture again.")));
  }
  const persisted: PersistedComposerImageAttachment = {
    id: capture.id,
    name: file.name,
    mimeType: file.type,
    sizeBytes: file.size,
    dataUrl,
    source,
  };
  await store.appendPersistedAttachments(target, [image], [persisted]);
  if (!store.getComposerDraft(target)?.persistedAttachments.some(({ id }) => id === capture.id)) {
    throw new Error(m(msg("The captured window could not be saved to the draft.")));
  }

  // Paint the attachment before removing the capture overlay to avoid missing frames at landing.
  if (getPendingSnapShotAnimations().some((animation) => animation.id === capture.id)) {
    await afterNextPaint();
    await waitForSnapShotAnimationDestination(capture.id).catch(() => undefined);
    finishSnapShotAnimation(capture.id);
    await afterNextPaint();
  }
  await bridge.acknowledgeSnapShot(capture.id);
  dispatchSnapShotComposerFocus();
}
