import type {
  ComposerContextId,
  ComposerContextRecord,
  ThreadContextRecord,
  ThreadRef,
} from "@t3tools/contracts/single-server";
import { ThreadId } from "@t3tools/contracts/single-server";
import {
  formatComposerContextReference,
  threadContextRecord,
} from "@t3tools/shared/single-server/composerContextReferences";
import { replaceThreadLinks, type ThreadLink } from "@t3tools/shared/single-server/threadLinks";

export function parseLocalThreadLinkHref(href: string, origin: string | null): ThreadLink | null {
  if (origin === null) return null;
  const absolutePrefix = new URL(origin).origin + "/threads/";
  const segment = href.startsWith(absolutePrefix)
    ? href.slice(absolutePrefix.length)
    : href.startsWith("/threads/")
      ? href.slice("/threads/".length)
      : null;
  if (segment === null || !segment || /[/?#]/.test(segment)) return null;
  try {
    return { threadId: ThreadId.make(decodeURIComponent(segment)) };
  } catch {
    return null;
  }
}

export function localThreadLinkContextReferences(
  text: string,
  copied: ReadonlyArray<ComposerContextRecord>,
  origin: string | null,
  title: (ref: ThreadRef) => string | undefined,
  accept: (record: ThreadContextRecord) => ComposerContextId | undefined = (record) =>
    record.contextId,
): { readonly text: string; readonly records: ReadonlyArray<ThreadContextRecord> } {
  if (origin === null) return { text, records: [] };
  const prefix = new URL(origin).origin + "/threads/";
  const escaped = prefix.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const pattern = new RegExp(escaped + "[A-Za-z0-9_%~-]+(?![\\w%/?#=&@+-])", "g");
  let marker = "paperkite-local-link-";
  while (text.includes(marker)) marker += "-";
  const links = new Map<
    string,
    { readonly href: string; readonly placeholder: string; readonly ref: ThreadRef }
  >();
  // The native Markdown scanner keeps code and nested links literal; placeholders let it do so
  // without adding browser-origin-dependent behavior to shared model-facing link formats.
  const prepared = text.replace(pattern, (href) => {
    try {
      const threadId = ThreadId.make(decodeURIComponent(href.slice(prefix.length)));
      const id = marker + links.size + "-end";
      const placeholder = `/threads/${id}`;
      links.set(id, { href, placeholder, ref: { threadId } });
      return placeholder;
    } catch {
      return href;
    }
  });
  const records = new Map<ComposerContextId, ThreadContextRecord>();
  let rewritten = replaceThreadLinks(prepared, (link, label) => {
    const local = links.get(link.threadId);
    if (local === undefined) return undefined;
    const record =
      copied.find(
        (candidate): candidate is ThreadContextRecord =>
          candidate.kind === "thread" &&
          "threadId" in candidate &&
          candidate.threadId === local.ref.threadId,
      ) ?? threadContextRecord(local.ref, title(local.ref) ?? label?.trim() ?? "Thread");
    const contextId = accept(record);
    if (contextId === undefined) return undefined;
    records.set(record.contextId, record);
    return formatComposerContextReference({ ...record, contextId });
  });
  for (const link of links.values()) {
    rewritten = rewritten.replaceAll(link.placeholder, link.href);
  }
  return { text: rewritten, records: [...records.values()] };
}
