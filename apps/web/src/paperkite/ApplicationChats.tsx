import { settlePromise } from "@t3tools/client-runtime/single-server/state/runtime";
import { EMPTY_APPLICATION_CHAT_TITLE } from "./applicationChatTitle";
import { threadRef } from "@t3tools/client-runtime/single-server/references";
import type { ThreadShell } from "@t3tools/client-runtime/single-server/state/models";
import { threadRuntimeIsActive } from "@t3tools/client-runtime/single-server/state/shell";
import {
  AuthOrchestrationOperateScope,
  type ProjectId,
  type ThreadId,
} from "@t3tools/contracts/single-server";
import { useGT } from "gt-react";
import { BotIcon, MessagesSquareIcon, PlusIcon, Trash2Icon } from "lucide-react";
import { useContext, useState } from "react";
import { ThreadDetailsControl } from "../components/chat/ThreadDetailsControl";
import { ThreadDetailsSection } from "../components/chat/ThreadDetailsSection";
import { useOpenThreadFamily } from "../components/ThreadRouteView";
import { Button } from "../components/ui/button";
import { Spinner } from "../components/ui/spinner";
import { toastManager } from "../components/ui/toast";
import { useThreadHasUnsentDraft } from "../composerDraftStore";
import { useThreadActions } from "../hooks/useThreadActions";
import { readLocalApi } from "../localApi";
import { selectThreadRightPanelState, useRightPanelStore } from "../rightPanelStore";
import { readThreadShell, useVisibleThreadShells } from "../state/entities";
import { useOlderSettledShelf } from "../state/olderSettledShelf";
import { orchestration } from "../state/orchestration";
import { useAtomQueryRunner } from "../state/use-atom-query-runner";
import { useServerScope } from "../state/session";
import { ApplicationPanel } from "./ApplicationPanel";

const CHAT_PAGE_SIZE = 12;

function isWorking(chat: ThreadShell) {
  return (
    threadRuntimeIsActive(chat.runtime) ||
    chat.pendingBackgroundTasks.length > 0 ||
    ["preparing", "queued", "starting", "running", "waiting"].includes(chat.source.status)
  );
}

function ConversationRow({
  chat,
  loadFamily,
  parent,
  opened,
  onOpen,
  onDelete,
}: {
  chat: ThreadShell;
  loadFamily: boolean;
  parent: string | undefined;
  opened: boolean;
  onOpen: () => void;
  onDelete: (() => void) | undefined;
}) {
  const gt = useGT();
  // Settled agents can be absent from the shell. Load only the displayed roots.
  useOpenThreadFamily(loadFamily ? threadRef(chat.id) : null, loadFamily);
  const draft = useThreadHasUnsentDraft(threadRef(chat.id));
  const title = chat.title === EMPTY_APPLICATION_CHAT_TITLE ? gt("New chat") : chat.title;
  const agent = chat.lineage.relationshipToParent === "subagent";
  const working = isWorking(chat);
  const state =
    chat.hasPendingApprovals || chat.pendingSubagentRequest === "approval"
      ? gt("Needs approval")
      : chat.hasPendingUserInput || chat.pendingSubagentRequest === "user_input"
        ? gt("Needs input")
        : working
          ? gt("Running")
          : chat.source.status === "failed"
            ? gt("Failed")
            : draft
              ? gt("Draft")
              : opened
                ? gt("Open", { $context: "application stage" })
                : null;
  return (
    <div className="flex min-w-0 items-center gap-1">
      <ThreadDetailsControl
        part="primary"
        variant="ghost"
        size="sm"
        multiline
        onClick={onOpen}
        title={title}
      >
        {working ? <Spinner /> : agent ? <BotIcon /> : <MessagesSquareIcon />}
        <span className="min-w-0 flex-1 truncate text-left">
          {title}
          {parent ? (
            <span className="block truncate text-2xs text-muted-foreground">{parent}</span>
          ) : null}
        </span>
        {state ? <span className="text-2xs text-muted-foreground">{state}</span> : null}
      </ThreadDetailsControl>
      {onDelete && !working ? (
        <Button
          variant="ghost-muted"
          size="icon-xs"
          aria-label={gt('Delete chat "{title}"', { title })}
          onClick={onDelete}
        >
          <Trash2Icon />
        </Button>
      ) : null}
    </div>
  );
}

export function ApplicationChats({
  projectId,
  hostId,
  draft,
  onNewChat,
  compact = false,
  onShowAll,
}: {
  projectId: ProjectId;
  hostId: ThreadId;
  draft: boolean;
  compact?: boolean;
  onNewChat: (() => void) | undefined;
  onShowAll?: () => void;
}) {
  const gt = useGT();
  const application = useContext(ApplicationPanel);
  const canOperate = useServerScope(AuthOrchestrationOperateScope);
  const { deleteThread } = useThreadActions();
  const loadThreadFamily = useAtomQueryRunner(orchestration.threadFamily, {
    reportFailure: false,
    refresh: true,
  });
  const [limit, setLimit] = useState(CHAT_PAGE_SIZE);
  const [deleting, setDeleting] = useState(false);
  const host = threadRef(hostId);
  const surfaces = useRightPanelStore(
    (state) => selectThreadRightPanelState(state.byThreadKey, host).surfaces,
  );
  const opened = new Set(
    surfaces.flatMap((s) =>
      s.kind === "thread" ? [s.threadId] : s.kind === "assistant" ? [hostId] : [],
    ),
  );
  const threads = useVisibleThreadShells()
    .filter((t) => t.projectId === projectId && !t.archivedAt && !t.deletedAt)
    .toSorted((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  const shelf = useOlderSettledShelf({
    projectIds: [projectId],
    expanded: !compact,
    visibleCount: threads.length,
  });
  const titles = new Map(
    threads.map((thread) => [
      thread.id,
      thread.title === EMPTY_APPLICATION_CHAT_TITLE ? gt("New chat") : thread.title,
    ]),
  );
  const parents = new Set(threads.map((thread) => thread.lineage.parentThreadId));
  const agents = threads.filter((t) => t.lineage.relationshipToParent === "subagent");
  const chats = threads.filter((t) => t.lineage.relationshipToParent !== "subagent");
  const show = (id: ThreadId) => {
    const store = useRightPanelStore.getState();
    store.setThreadPanelOpen(host, "popover", false);
    if (id === hostId) store.open(host, "assistant");
    else store.openThread(host, id);
  };
  const remove = async (chat: ThreadShell) => {
    if (deleting || !canOperate) return;
    const api = readLocalApi();
    if (!api) return;
    setDeleting(true);
    const confirmed = await settlePromise(() =>
      api.dialogs.confirm(
        [
          gt('Delete thread "{title}"?', {
            title: chat.title === EMPTY_APPLICATION_CHAT_TITLE ? gt("New chat") : chat.title,
          }),
          gt("This permanently clears conversation history for this thread."),
        ].join("\n"),
        { variant: "destructive" },
      ),
    );
    if (confirmed._tag !== "Success" || !confirmed.value) {
      setDeleting(false);
      return;
    }
    // A native delete also removes legacy children. Check again after confirmation
    // because the initial list can omit settled chats or change behind the dialog.
    const family = await loadThreadFamily({ threadId: chat.id });
    const current = readThreadShell(threadRef(chat.id));
    if (
      family._tag !== "Success" ||
      family.value.threads.some((t) => t.lineage.parentThreadId === chat.id && !t.deletedAt) ||
      current?.projectId !== projectId ||
      isWorking(current)
    ) {
      toastManager.add({ type: "error", title: gt("Could not delete the side chat") });
    } else {
      const result = await deleteThread(threadRef(chat.id));
      if (result._tag === "Success") {
        if (chat.id !== hostId)
          useRightPanelStore.getState().closeSurface(host, "thread:" + chat.id);
      } else toastManager.add({ type: "error", title: gt("Could not delete the side chat") });
    }
    setDeleting(false);
  };
  const row = (chat: ThreadShell) => {
    const parent = chat.lineage.parentThreadId;
    // The native service deletes legacy side chats along with their parent.
    const hasChildren = parents.has(chat.id);
    const canDelete =
      !compact &&
      canOperate &&
      !deleting &&
      !hasChildren &&
      chat.lineage.relationshipToParent !== "subagent";
    return (
      <ConversationRow
        key={chat.id}
        chat={chat}
        loadFamily={!compact && !parent}
        parent={parent ? titles.get(parent) : undefined}
        opened={opened.has(chat.id)}
        onOpen={() => show(chat.id)}
        onDelete={
          canDelete
            ? () => {
                if (chat.id === hostId) application?.guardNavigation(() => void remove(chat));
                else void remove(chat);
              }
            : undefined
        }
      />
    );
  };
  const prefix = compact ? "details" : "panel";
  return (
    <>
      <ThreadDetailsSection
        title={gt("Chats")}
        headingId={prefix + "-application-chats"}
        separated={false}
        actions={
          onNewChat ? (
            <Button size="xs" variant="ghost" onClick={onNewChat}>
              <PlusIcon />
              {gt("New chat")}
            </Button>
          ) : undefined
        }
      >
        <div className="flex flex-col">
          {draft ? (
            <ThreadDetailsControl size="sm" variant="ghost" onClick={() => show(hostId)}>
              <MessagesSquareIcon />
              {gt("Draft")}
            </ThreadDetailsControl>
          ) : null}
          {chats.slice(0, compact ? 4 : limit).map(row)}
          {compact ? (
            <ThreadDetailsControl size="sm" variant="ghost" tone="muted" onClick={onShowAll}>
              <BotIcon />
              {gt("Chats and agents")}
            </ThreadDetailsControl>
          ) : shelf.failed ? (
            <Button size="sm" variant="ghost" onClick={shelf.retry}>
              {gt("Try again")}
            </Button>
          ) : chats.length > limit || shelf.unloadedCount(threads) > 0 ? (
            <Button
              size="sm"
              variant="ghost"
              disabled={shelf.loading}
              onClick={() => {
                if (chats.length <= limit) shelf.grow(shelf.pages + 1);
                setLimit(limit + CHAT_PAGE_SIZE);
              }}
            >
              {gt("Show older chats")}
            </Button>
          ) : null}
        </div>
      </ThreadDetailsSection>
      {!compact ? (
        <ThreadDetailsSection title={gt("Agents")} headingId={prefix + "-application-agents"}>
          <div>
            {agents.length ? (
              agents.map(row)
            ) : (
              <p className="px-2.5 text-xs text-muted-foreground">
                {gt("No agents for this application yet.")}
              </p>
            )}
          </div>
        </ThreadDetailsSection>
      ) : null}
    </>
  );
}
