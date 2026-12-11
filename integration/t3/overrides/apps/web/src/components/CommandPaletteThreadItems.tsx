import type { ThreadId } from "@t3tools/contracts/single-server";
import { threadRef as makeThreadRef } from "@t3tools/client-runtime/single-server/references";
import { findForMessageMatch, openThreadFindOnQuery } from "./chat/threadFindStore";
import {
  claimThreadOpen,
  nextShownOrder,
  type ShownOrder,
} from "@t3tools/client-runtime/single-server/state/thread-search";
import {
  foldSearchQuery,
  PALETTE_MESSAGE_LIMIT,
  pickedQuery,
  rankMessageMatches,
} from "@t3tools/shared/paletteSearch";
import { useNavigate } from "@tanstack/react-router";
import { MessageSquareIcon } from "lucide-react";
import { useState } from "react";
import { useMessages } from "gt-react";
import { applyProviderInstanceSettings, deriveProviderInstanceEntries } from "../providerInstances";
import { useDelegatedUnderParent, useVisibleThreadShells } from "../state/entities";
import { useServerProviders } from "../state/environments";
import { useThreadSearch } from "../state/queries";
import { useServerConfig } from "../state/server";
import { threadCommands } from "../state/threads";
import { useAtomCommand } from "../state/use-atom-command";
import { buildThreadRouteParams } from "../threadRoutes";
import { formatRelativeTimeLabel } from "../timestampFormat";
import { buildThreadActionItems, ITEM_ICON_CLASS } from "./CommandPalette.logic";
import { useProjectLookups } from "./CommandPaletteLookups";
import { ThreadCommandSubtitle } from "./ThreadCommandSubtitle";
import { ThreadRowLeadingStatus, ThreadRowTrailingStatus } from "./ThreadStatusIndicators";
function useProviderEntryByInstanceId() {
  const providers = useServerProviders();
  const config = useServerConfig();
  const derived = deriveProviderInstanceEntries(providers);
  const entries = config ? applyProviderInstanceSettings(derived, config.settings, null) : derived;
  return new Map(entries.map((entry) => [entry.instanceId, entry]));
}

/**
 * Every visible thread as a palette item, plus, for a non-empty
 * `threadSearchQuery`, the threads whose messages match, best first.
 */
export function useCommandPaletteThreadItems(input: {
  readonly activeThread: {
    readonly id: ThreadId;
  } | null;
  readonly threadSearchQuery: string;
}) {
  const { activeThread, threadSearchQuery } = input;
  const messages = useMessages();
  const navigate = useNavigate();
  const threads = useVisibleThreadShells();
  const delegatedUnderParent = useDelegatedUnderParent();
  const providerEntryByInstanceId = useProviderEntryByInstanceId();
  const messageSearch = useThreadSearch(threadSearchQuery);
  const { projectByKey } = useProjectLookups();
  const visitThread = useAtomCommand(threadCommands.visit, {
    reportFailure: false,
  });
  // Ranking is relative to when the palette opened, so rows do not reorder as time passes.
  const [now] = useState(() => Date.now());
  const threadItems = buildThreadActionItems(
    {
      threads,
      delegatedUnderParent,
      ...(activeThread
        ? {
            activeThread,
          }
        : {}),
      projectByKey,
      icon: <MessageSquareIcon className={ITEM_ICON_CLASS} />,
      renderLeadingContent: (thread) => <ThreadRowLeadingStatus thread={thread} />,
      renderTrailingContent: (thread) => (
        <>
          <ThreadRowTrailingStatus thread={thread} />
        </>
      ),
      renderDescription: (thread, { projectTitle }) => {
        const modelInstanceId =
          thread.runtime?.providerInstanceId ?? thread.modelSelection.instanceId;
        const providerEntry = providerEntryByInstanceId.get(modelInstanceId) ?? null;
        return (
          <ThreadCommandSubtitle
            project={projectByKey.get(thread.projectId) ?? null}
            projectTitle={projectTitle ?? null}
            branch={null}
            worktreePath={null}
            isCurrent={thread.id === activeThread?.id}
            driverKind={providerEntry?.driverKind ?? null}
            providerDisplayName={
              thread.runtime?.providerName ?? providerEntry?.displayName ?? modelInstanceId
            }
            acpRegistryAgentId={providerEntry?.acpRegistryAgentId}
            acpRegistryIconUrl={providerEntry?.acpRegistryIconUrl}
          />
        );
      },
      runThread: async (thread) => {
        // A pick sends its open with the query, always, so the server records
        // it; the thread view then skips its own open. The open thread is no pick.
        const isOpen = activeThread?.id === thread.id;
        if (threadSearchQuery.trim().length > 0 && !threadSearchQuery.startsWith(">") && !isOpen) {
          // oxlint-disable-next-line react/purity -- runs in an event handler (oxc#27309)
          claimThreadOpen(thread.id, Date.now());
        }
        if (
          threadSearchQuery.trim().length > 0 &&
          !threadSearchQuery.startsWith(">") &&
          thread.lastVisitedAt !== undefined &&
          !isOpen
        ) {
          void visitThread({
            threadId: thread.id,
            visitedAt: thread.updatedAt,
            opened: true,
            searchQuery: pickedQuery(threadSearchQuery),
          });
        }
        await navigate({
          to: "/threads/$threadId",
          params: buildThreadRouteParams(makeThreadRef(thread.id)),
        });
      },
    },
    messages,
  );
  const itemByValue = new Map(threadItems.map((item) => [item.value, item]));
  const itemForMatch = (match: (typeof messageSearch.matches)[number]) =>
    itemByValue.get(`thread:${match.threadId}`);
  const rankedMessageItems = rankMessageMatches(
    messageSearch.matches,
    (match) => itemForMatch(match)?.threadSearch,
    foldSearchQuery(threadSearchQuery),
    now,
    {
      withoutTitleMatches: true,
    },
  ).flatMap((match) => {
    const item = itemForMatch(match);
    if (!item) return [];
    // The snippet replaces the project line, so a message row is as tall as a title row.
    const { description: _description, ...rest } = item;
    return [
      {
        ...rest,
        // When the matching message was written, not when the thread last moved.
        ...(match.messageCreatedAt
          ? {
              timestamp: formatRelativeTimeLabel(match.messageCreatedAt, undefined, messages),
            }
          : {}),
        threadContentMatch: {
          source: match.source,
          snippet: match.snippet,
          query: messageSearch.query,
        },
        // Opens the thread with find on the word at the matched message, so it is in view.
        run: async () => {
          await item.run();
          openThreadFindOnQuery(match.threadId, findForMessageMatch(match, messageSearch.query));
        },
      },
    ];
  });

  // Rows already shown keep their places when a slower environment answers.
  const [shownOrder, setShownOrder] = useState<ShownOrder | null>(null);
  const order = nextShownOrder(
    shownOrder,
    messageSearch.query,
    rankedMessageItems.map((item) => item.value),
    PALETTE_MESSAGE_LIMIT,
  );
  if (order !== shownOrder) setShownOrder(order);
  const messageItemByValue = new Map(rankedMessageItems.map((item) => [item.value, item]));
  const threadMessageItems = order.keys
    .slice(0, order.shown)
    .flatMap((value) => messageItemByValue.get(value) ?? []);
  return {
    threadItems,
    threadMessageItems,
    now,
    isSearchPending: messageSearch.isPending,
    isSearchFailed: messageSearch.failed,
  };
}
