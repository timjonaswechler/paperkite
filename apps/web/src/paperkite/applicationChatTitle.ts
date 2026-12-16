import { formatSubagentDisplayTitle } from "@t3tools/client-runtime/state/subagent-display";
import type { ThreadShell } from "@t3tools/client-runtime/single-server/state/models";
import type { useGT } from "gt-react";

// The server's first-message title generator recognizes this exact placeholder.
// Localize its display name only, so every locale still gets automatic titles.
export const EMPTY_APPLICATION_CHAT_TITLE = "New thread";

// A sent conversation can keep the placeholder while the title is generated.
export function applicationChatTitle(
  chat:
    | (Pick<ThreadShell, "title" | "itemCount"> & Partial<Pick<ThreadShell, "lineage">>)
    | null
    | undefined,
  gt: ReturnType<typeof useGT>,
): string {
  if (!chat) return gt("Draft");
  if (chat.lineage?.relationshipToParent === "subagent")
    return formatSubagentDisplayTitle(chat.title);
  if (chat.title !== EMPTY_APPLICATION_CHAT_TITLE) return chat.title;
  return chat.itemCount === 0 ? gt("Draft") : gt("New chat");
}
