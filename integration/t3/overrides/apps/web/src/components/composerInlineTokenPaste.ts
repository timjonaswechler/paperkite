import type { ComposerContextClipboardFragment } from "@t3tools/contracts/single-server";
import type { ThreadRef } from "@t3tools/contracts/single-server";
import { ComposerContextId } from "@t3tools/contracts/single-server";
import { ComposerContextRecord } from "@t3tools/contracts/single-server";
import {
  COMPOSER_CONTEXT_CLIPBOARD_MIME,
  decodeComposerContextFragment,
  decodeComposerContextClipboardHtml,
} from "@t3tools/shared/single-server/composerContextClipboard";
import {
  collectComposerContextReferences,
  formatComposerContextReference,
  replaceComposerContextReferences,
  threadLinkContextReferences,
} from "@t3tools/shared/single-server/composerContextReferences";
import { readThreadShell } from "~/state/entities";
import { localThreadLinkContextReferences } from "../lib/localThreadLinks";
const threadTitle = (ref: ThreadRef) => readThreadShell(ref)?.title;
function pastedThreadContexts(
  text: string,
  fragment: ComposerContextClipboardFragment | null,
  accept?: Parameters<typeof threadLinkContextReferences>[3],
) {
  const copied = fragment?.records ?? [];
  const legacy = threadLinkContextReferences(text, copied, threadTitle, accept);
  const local = localThreadLinkContextReferences(
    legacy.text,
    copied,
    globalThis.location?.origin ?? null,
    threadTitle,
    accept,
  );
  return {
    text: local.text,
    records: [...legacy.records, ...local.records],
  };
}

// Matches ProseMirror's default clipboard parser, which a custom handlePaste bypasses.
export function readPastedPlainText(clipboardData: Pick<DataTransfer, "getData">): string {
  return clipboardData.getData("text/plain").replace(/\r\n?/g, "\n");
}

/** Pasted thread links count as context too, so they become chips like a copied chip does. */
export function readPastedComposerContext(
  clipboardData: Pick<DataTransfer, "getData">,
): ComposerContextClipboardFragment | null {
  const pastedText = clipboardData.getData("text/plain");
  const decodedFragment =
    decodeComposerContextFragment(clipboardData.getData(COMPOSER_CONTEXT_CLIPBOARD_MIME)) ??
    decodeComposerContextClipboardHtml(clipboardData.getData("text/html"));
  const threads = pastedThreadContexts(pastedText, decodedFragment);
  const source = decodedFragment?.source ?? (threads.records[0] ? {} : null);
  if (source === null) return null;
  const pastedIds = new Set<string>(
    collectComposerContextReferences(threads.text).map((occurrence) => occurrence.contextId),
  );
  const records = new Map<string, ComposerContextRecord>();
  for (const record of [...(decodedFragment?.records ?? []), ...threads.records]) {
    if (
      record.kind === "preview-annotation" &&
      !("payload" in record) &&
      pastedIds.has(record.contextId) &&
      record.screenshotContextId
    ) {
      pastedIds.add(record.screenshotContextId);
    }
    records.set(record.contextId, record);
  }
  return {
    version: 2,
    source,
    records: [...records.values()].filter((record) => pastedIds.has(record.contextId)),
  };
}
export function importPastedComposerText(
  clipboardData: Pick<DataTransfer, "getData">,
  importContextFragment?: (
    fragment: ComposerContextClipboardFragment,
  ) => ReadonlyMap<string, string>,
): string {
  const pastedText = readPastedPlainText(clipboardData);
  const fragment = importContextFragment ? readPastedComposerContext(clipboardData) : null;
  const rewrittenIds =
    fragment && fragment.records.length > 0 ? importContextFragment!(fragment) : null;
  if (!rewrittenIds || rewrittenIds.size === 0) return pastedText;
  const nextId = (contextId: string) => {
    const id = rewrittenIds.get(contextId);
    return id ? ComposerContextId.make(id) : undefined;
  };
  const text = replaceComposerContextReferences(pastedText, (occurrence) => {
    const contextId = nextId(occurrence.contextId);
    return contextId
      ? formatComposerContextReference({
          ...occurrence,
          contextId,
          kind: occurrence.kind === "element" ? "preview-annotation" : occurrence.kind,
        })
      : occurrence.source;
  });
  // A thread the import refused, on a machine this agent cannot read, stays the link it was.
  return pastedThreadContexts(text, fragment, (record) => nextId(record.contextId)).text;
}
