import type { ThreadRef } from "@t3tools/contracts/single-server";
import { mFallback, msg } from "gt-i18n";
import type { MFunctionType } from "gt-i18n/types";
import { formatThreadLink, replaceThreadLinks, type ThreadLink } from "./threadLinks.ts";

export function unknownThreadLinkLabel(
  _link: ThreadLink,
  resolve: MFunctionType = mFallback,
): string {
  return resolve(msg("Thread no longer available"));
}

/** Refresh known local titles; unresolved links become their literal label or an unavailable notice. */
export function relabelThreadLinks(
  markdown: string,
  title: (ref: ThreadRef, label: string | undefined) => string | undefined,
  resolve: MFunctionType = mFallback,
): string {
  return replaceThreadLinks(markdown, (ref, label) => {
    const current = title(ref, label);
    return current === undefined
      ? label?.trim() || unknownThreadLinkLabel(ref, resolve)
      : formatThreadLink(ref, current.trim() || label || ref.threadId);
  });
}
