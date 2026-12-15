import { settlePromise } from "@t3tools/client-runtime/single-server/state/runtime";
import { applicationChatTitle } from "./applicationChatTitle";
import { threadRef } from "@t3tools/client-runtime/single-server/references";
import type { ThreadShell } from "@t3tools/client-runtime/single-server/state/models";
import { threadRuntimeIsActive } from "@t3tools/client-runtime/single-server/state/shell";
import {
  AuthOrchestrationOperateScope,
  type ProjectId,
  type ThreadId,
} from "@t3tools/contracts/single-server";
import { useGT } from "gt-react";
import {
  BotIcon,
  EllipsisIcon,
  MessagesSquareIcon,
  PlusIcon,
  Trash2Icon,
  XIcon,
} from "lucide-react";
import { useContext, useState } from "react";
import { ThreadDetailsControl } from "../components/chat/ThreadDetailsControl";
import { ThreadDetailsSection } from "../components/chat/ThreadDetailsSection";
import { useOpenThreadFamily } from "../components/ThreadRouteView";
import { Button } from "../components/ui/button";
import { Spinner } from "../components/ui/spinner";
import { toastManager } from "../components/ui/toast";
import { composerDraftHasUserContent, useComposerThreadDraft } from "../composerDraftStore";
import { cn } from "../lib/utils";
import { Menu, MenuItem, MenuPopup, MenuTrigger } from "../components/ui/menu";
import { DraftIndicator, draftSurfaceClassName, useDraftPreview } from "./ChatDraft";
import { useClosedViewStore } from "../closedViewStore";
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

// Keep the family mounted once an older tab's missing shell has loaded.
// The project and visibility filters below still decide which rows appear.
function RestoreTab({ id, missing }: { id: ThreadId; missing: boolean }) {
  useOpenThreadFamily(threadRef(id), missing);
  return null;
}

function ConversationRow({
  id,
  chat,
  loadFamily,
  parent,
  active,
  onOpen,
  onClose,
  onDelete,
}: {
  id: ThreadId;
  chat: ThreadShell | undefined;
  loadFamily: boolean;
  parent: string | undefined;
  active: boolean;
  onOpen: () => void;
  onClose: (() => void) | undefined;
  onDelete: (() => void) | undefined;
}) {
  const gt = useGT();
  const [menu, setMenu] = useState<{ x: number; y: number } | "trigger" | null>(null);
  useOpenThreadFamily(loadFamily ? threadRef(id) : null, loadFamily);
  const composer = useComposerThreadDraft(threadRef(id));
  const unsent = composerDraftHasUserContent(composer);
  const preview = useDraftPreview(unsent ? composer : null);
  const title = applicationChatTitle(chat, gt);
  const agent = chat?.lineage.relationshipToParent === "subagent";
  const working = chat && isWorking(chat);
  const state =
    chat?.hasPendingApprovals || chat?.pendingSubagentRequest === "approval"
      ? gt("Needs approval")
      : chat?.hasPendingUserInput || chat?.pendingSubagentRequest === "user_input"
        ? gt("Needs input")
        : working
          ? gt("Running")
          : chat?.source.status === "failed"
            ? gt("Failed")
            : onClose
              ? gt("Open", { $context: "application stage" })
              : null;
  const secondLine = unsent ? preview : parent;
  return (
    <div
      className={cn(
        "flex min-w-0 items-center rounded-md",
        unsent ? draftSurfaceClassName : active && "bg-sidebar-row-active",
      )}
      onContextMenu={(event) => {
        if (!event.currentTarget.contains(event.target as Node)) return;
        event.preventDefault();
        event.stopPropagation();
        setMenu({ x: event.clientX, y: event.clientY });
      }}
    >
      <ThreadDetailsControl
        part="primary"
        variant="ghost"
        size="sm"
        multiline
        aria-current={active ? "true" : undefined}
        onClick={onOpen}
        onKeyDown={(event) => {
          if (event.key !== "ContextMenu" && !(event.shiftKey && event.key === "F10")) return;
          event.preventDefault();
          const rect = event.currentTarget.getBoundingClientRect();
          setMenu({ x: rect.left, y: rect.bottom });
        }}
        title={title}
      >
        {working ? <Spinner /> : agent ? <BotIcon /> : <MessagesSquareIcon />}
        <span className="min-w-0 flex-1 text-left">
          <span className="flex items-center gap-1.5">
            <span className="truncate">{title}</span>
            {unsent ? <DraftIndicator /> : null}
          </span>
          {secondLine ? (
            <span className="block truncate text-2xs text-muted-foreground">{secondLine}</span>
          ) : null}
        </span>
        {state ? <span className="shrink-0 text-2xs text-muted-foreground">{state}</span> : null}
      </ThreadDetailsControl>
      <Menu open={menu !== null} onOpenChange={(open) => setMenu(open ? "trigger" : null)}>
        <MenuTrigger
          render={
            <Button
              variant="ghost-muted"
              size="icon-xs"
              aria-label={gt("More actions for {name}", { name: title })}
            />
          }
        >
          <EllipsisIcon />
        </MenuTrigger>
        <MenuPopup
          align="end"
          anchor={
            menu && menu !== "trigger"
              ? { getBoundingClientRect: () => new DOMRect(menu.x, menu.y, 0, 0) }
              : undefined
          }
        >
          {!active && (
            <MenuItem onClick={onOpen}>
              {agent ? <BotIcon /> : <MessagesSquareIcon />}
              {onClose ? gt("Switch to tab") : agent ? gt("Open agent") : gt("Open chat")}
            </MenuItem>
          )}
          {onClose && (
            <MenuItem onClick={onClose}>
              <XIcon />
              {gt("Close tab")}
            </MenuItem>
          )}
        </MenuPopup>
      </Menu>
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
  const panel = useRightPanelStore((state) => selectThreadRightPanelState(state.byThreadKey, host));
  const opened = new Map<ThreadId, string>();
  for (const surface of panel.surfaces) {
    if (surface.kind === "assistant") opened.set(hostId, surface.id);
    if (surface.kind === "thread") opened.set(surface.threadId, surface.id);
  }
  const threads = useVisibleThreadShells()
    .filter((t) => t.projectId === projectId && !t.archivedAt && !t.deletedAt)
    .toSorted((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  const shelf = useOlderSettledShelf({
    projectIds: [projectId],
    expanded: !compact,
    visibleCount: threads.length,
  });
  const titles = new Map(threads.map((thread) => [thread.id, applicationChatTitle(thread, gt)]));
  const parents = new Set(threads.map((thread) => thread.lineage.parentThreadId));
  const byId = new Map(threads.map((t) => [t.id, t]));
  // The local first draft has a panel tab before a shell exists. It can also
  // be reopened from this list after the user closes its tab.
  if (draft) byId.delete(hostId);
  const tabIds = [...opened.keys()].filter((id) => byId.has(id) || (draft && id === hostId));
  const isAgent = (id: ThreadId) => byId.get(id)?.lineage.relationshipToParent === "subagent";
  const recent = [...byId.keys()].filter((id) => !opened.has(id));
  const closedViews = useClosedViewStore((state) => state.entries);
  const closedChats = new Set<ThreadId>();
  // The sidebar's recent tab history keeps a just-closed row in reach even
  // if another conversation has received a newer reply.
  for (const entry of closedViews) {
    if (entry.kind !== "panel-tab" || entry.threadRef.threadId !== hostId) continue;
    const id =
      entry.surface.kind === "thread"
        ? entry.surface.threadId
        : entry.surface.kind === "assistant"
          ? hostId
          : null;
    if (id && !opened.has(id) && !isAgent(id) && (byId.has(id) || (draft && id === hostId)))
      closedChats.add(id);
  }
  if (draft && !opened.has(hostId)) closedChats.add(hostId);
  for (const id of recent) if (!isAgent(id)) closedChats.add(id);
  const openChats = compact ? tabIds : tabIds.filter((id) => !isAgent(id));
  const agents = [...tabIds, ...recent].filter(isAgent);
  // Only older, closed conversations are paginated. Every tab stays reachable.
  const closedLimit = compact ? 4 : limit;
  const chats = [...openChats, ...[...closedChats].slice(0, closedLimit)];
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
            title: applicationChatTitle(chat, gt),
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
  const row = (id: ThreadId) => {
    const chat = byId.get(id);
    const surfaceId = opened.get(id);
    const parent = chat?.lineage.parentThreadId;
    // The native service deletes legacy side chats along with their parent.
    const hasChildren = parents.has(id);
    const canDelete =
      chat &&
      !compact &&
      canOperate &&
      !deleting &&
      !hasChildren &&
      chat.lineage.relationshipToParent !== "subagent";
    return (
      <ConversationRow
        key={id}
        id={id}
        chat={chat}
        loadFamily={!compact && !!chat && !parent}
        parent={parent ? titles.get(parent) : undefined}
        active={panel.isOpen && panel.activeSurfaceId === surfaceId}
        onOpen={() => show(id)}
        onClose={
          surfaceId ? () => useRightPanelStore.getState().closeSurface(host, surfaceId) : undefined
        }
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
      {panel.surfaces.map((surface) =>
        surface.kind === "thread" ? (
          <RestoreTab
            key={surface.id}
            id={surface.threadId}
            missing={!byId.has(surface.threadId)}
          />
        ) : null,
      )}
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
          {chats.map(row)}
          {compact ? (
            <ThreadDetailsControl size="sm" variant="ghost" tone="muted" onClick={onShowAll}>
              <BotIcon />
              {gt("Chats and agents")}
            </ThreadDetailsControl>
          ) : shelf.failed ? (
            <Button size="sm" variant="ghost" onClick={shelf.retry}>
              {gt("Try again")}
            </Button>
          ) : closedChats.size > closedLimit || shelf.unloadedCount(threads) > 0 ? (
            <Button
              size="sm"
              variant="ghost"
              disabled={shelf.loading}
              onClick={() => {
                if (closedChats.size <= closedLimit) shelf.grow(shelf.pages + 1);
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
