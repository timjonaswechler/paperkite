import type { ThreadRef } from "@t3tools/contracts/single-server";
import { type ThreadLink } from "@t3tools/shared/single-server/threadLinks";
import { useGT, useMessages } from "gt-react";
import { threadLinkCandidates } from "@t3tools/shared/single-server/threadLinks";
import { unknownThreadLinkLabel } from "@t3tools/shared/single-server/threadLinksCopy";
import { localThreadMarkdown } from "../../lib/threadReference";
import { useThreadShell } from "../../state/entities";
import { orchestration } from "../../state/orchestration";
import { useServerQuery } from "../../state/query";
import { UnresolvedChip } from "../contextChipParts";
import { ThreadContextChip } from "../ThreadContextChip";

/** `label` is the link's written text; an autolink has none. */
export function MarkdownThreadLink(props: {
  /** The thread the link is written in; a linked environment's thread can open in its right panel. */
  readonly threadRef?: ThreadRef | undefined;
  readonly link: ThreadLink;
  readonly exact?: boolean;
  readonly label: string | null;
}) {
  const gt = useGT();
  const messages = useMessages();
  const candidates = props.exact
    ? [
        {
          threadId: props.link.threadId,
        },
      ]
    : threadLinkCandidates(props.link);
  const writtenRef = candidates[0]!;
  const reachable = true;
  const written = useThreadShell(reachable ? writtenRef : null);
  const lookup = useServerQuery(
    written === null && reachable
      ? orchestration.threadLinkMetadata({
          threadIds: candidates.map((ref) => ref.threadId),
        })
      : null,
  );
  const settled = lookup.isSuccess && !lookup.isPending;
  const target =
    written !== null
      ? {
          ref: writtenRef,
          metadata: written,
        }
      : (candidates.flatMap((ref) => {
          const metadata = lookup.data?.[ref.threadId];
          return metadata
            ? [
                {
                  ref,
                  metadata,
                },
              ]
            : [];
        })[0] ?? null);
  const missing = target === null && (settled || !reachable);
  const resolved = target;
  if (missing && resolved === null) {
    const unknown = unknownThreadLinkLabel(props.link, messages);
    return <UnresolvedChip label={props.label ?? unknown} tooltip={unknown} />;
  }
  const ref = resolved?.ref ?? writtenRef;
  const title = resolved?.metadata.title.trim() || props.label || gt("Thread");
  return (
    <ThreadContextChip
      record={{
        ...ref,
        title,
      }}
      projectId={resolved?.metadata.projectId ?? null}
      {...(reachable
        ? {
            copyMarkdown: localThreadMarkdown(ref, title, window.location.origin),
          }
        : {})}
    />
  );
}
