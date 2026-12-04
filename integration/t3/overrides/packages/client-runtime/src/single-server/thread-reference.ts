import type { ThreadRef, ComposerContextClipboardFragment } from "@t3tools/contracts/single-server";
import { threadContextRecord } from "@t3tools/shared/single-server/composerContextReferences";
import { hostedThreadLink, formatThreadLink } from "@t3tools/shared/single-server/threadLinks";
import { mFallback, msg } from "gt-i18n";
import type { MFunctionType } from "gt-i18n/types";

export interface ThreadReferenceCopyTarget {
  readonly kind: "thread";
  readonly value: string;
  readonly description: string;
  readonly fragment: ComposerContextClipboardFragment;
  readonly clipboardTarget: string;
  readonly successTitle: string;
  readonly failureTitle: string;
}
export function threadChipCopyTarget(
  ref: ThreadRef,
  title: string,
  origin?: string,
  resolve: MFunctionType = mFallback,
): ThreadReferenceCopyTarget {
  const record = threadContextRecord(ref, title);
  return {
    kind: "thread",
    value: origin === undefined ? formatThreadLink(ref) : hostedThreadLink(ref, origin),
    description: record.title,
    fragment: { version: 2, records: [record] },
    clipboardTarget: "thread",
    successTitle: resolve(msg("Thread copied")),
    failureTitle: resolve(msg("Failed to copy thread")),
  };
}
