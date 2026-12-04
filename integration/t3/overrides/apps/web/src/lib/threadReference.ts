import type { ThreadReferenceCopyTarget } from "@t3tools/client-runtime/single-server/thread-reference";
import type { ThreadRef } from "@t3tools/contracts/single-server";
import { threadContextRecord } from "@t3tools/shared/single-server/composerContextReferences";
import { msg } from "gt-react";

import { m, type MessageResolver } from "../i18n/messages";

function localThreadUrl(ref: ThreadRef, origin: string): string {
  const id = encodeURIComponent(ref.threadId).replace(
    /[.!~*'()]/g,
    (character) => `%${character.charCodeAt(0).toString(16).toUpperCase()}`,
  );
  return `${new URL(origin).origin}/threads/${id}`;
}

export function localThreadMarkdown(ref: ThreadRef, title: string, origin: string): string {
  const href = localThreadUrl(ref, origin);
  const label = title
    .replace(/[[\]\\\r\n]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  return label ? `[${label}](${href})` : href;
}

export function threadChipCopyTarget(
  ref: ThreadRef,
  title: string,
  origin: string,
  resolve: MessageResolver = m,
): ThreadReferenceCopyTarget {
  const record = threadContextRecord(ref, title);
  return {
    kind: "thread",
    value: localThreadUrl(ref, origin),
    description: record.title,
    fragment: { version: 2, records: [record] },
    clipboardTarget: "thread",
    successTitle: resolve(msg("Thread copied")),
    failureTitle: resolve(msg("Failed to copy thread")),
  };
}
