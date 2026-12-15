import { sortPinnedThreadsByOrderKey } from "@t3tools/client-runtime/single-server/state/thread-sort";
import { settlePromise } from "@t3tools/client-runtime/single-server/state/runtime";
import { applicationChatTitle } from "./applicationChatTitle";
import { threadRef } from "@t3tools/client-runtime/single-server/references";
import type { ThreadShell } from "@t3tools/client-runtime/single-server/state/models";
import { applicationChatRoots } from "./applicationChatTree";
import { ApplicationChatStatus, CollapsedSubagentStatus, isWorking } from "./ApplicationChatStatus";
import { showApplicationThread, useApplicationChatTree } from "./ApplicationChatRelations";
import {
  AuthOrchestrationOperateScope,
  type ProjectId,
  type ThreadId,
} from "@t3tools/contracts/single-server";
import { useShallow } from "zustand/react/shallow";
import { useGT } from "gt-react";
import {
  BotIcon,
  ChevronDownIcon,
  ChevronRightIcon,
  EllipsisIcon,
  ListIcon,
  PinIcon,
  PinOffIcon,
  PencilIcon,
  EraserIcon,
  MessagesSquareIcon,
  PlusIcon,
  Trash2Icon,
  XIcon,
} from "lucide-react";
import { useContext, useId, useState, type ReactNode } from "react";
import { ThreadDetailsControl } from "../components/chat/ThreadDetailsControl";
import { ThreadDetailsSection } from "../components/chat/ThreadDetailsSection";
import { useOpenThreadFamily } from "../components/ThreadRouteView";
import { Button } from "../components/ui/button";
import { Input } from "../components/ui/input";
import {
  Dialog,
  DialogPopup,
  DialogTitle,
  DialogHeader,
  DialogPanel,
  DialogFooter,
} from "../components/ui/dialog";
import { discardComposerDraft } from "../lib/discardComposerDraft";
import { threadCommands } from "../state/threads";
import { useOrchestrationCommand } from "../state/use-orchestration-command";
import { toastManager } from "../components/ui/toast";
import {
  composerDraftHasUserContent,
  useComposerThreadDraft,
  useComposerDraftStore,
} from "../composerDraftStore";
import { cn } from "../lib/utils";
import { Menu, MenuItem, MenuPopup, MenuSeparator, MenuTrigger } from "../components/ui/menu";
import { DraftIndicator, draftSurfaceClassName, useDraftPreview } from "./ChatDraft";
import { useClosedViewStore } from "../closedViewStore";
import { useThreadActions } from "../hooks/useThreadActions";
import { readLocalApi } from "../localApi";
import { selectThreadRightPanelState, useRightPanelStore } from "../rightPanelStore";
import { readThreadShell } from "../state/entities";
import { useOlderSettledShelf } from "../state/olderSettledShelf";
import { orchestration } from "../state/orchestration";
import { useAtomQueryRunner } from "../state/use-atom-query-runner";
import { useServerScope } from "../state/session";
import { ApplicationPanel } from "./ApplicationPanel";

const CHAT_PAGE_SIZE = 12;

function RenameChat({ chat, onClose }: { chat: ThreadShell; onClose: () => void }) {
  const gt = useGT();
  const [title, setTitle] = useState(chat.title);
  const [saving, setSaving] = useState(false);
  const rename = useOrchestrationCommand(threadCommands.updateMetadata, { reportFailure: false });
  const save = async () => {
    if (saving || !title.trim()) return;
    setSaving(true);
    const result = await rename({ threadId: chat.id, title: title.trim() });
    setSaving(false);
    if (result._tag === "Success") onClose();
    else toastManager.add({ type: "error", title: gt("Failed to rename thread") });
  };
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !saving) onClose();
      }}
    >
      <DialogPopup>
        <form
          onSubmit={(event) => {
            event.preventDefault();
            void save();
          }}
        >
          <DialogHeader>
            <DialogTitle>{gt("Rename chat")}</DialogTitle>
          </DialogHeader>
          <DialogPanel>
            <Input
              aria-label={gt("Chat name")}
              value={title}
              onChange={(event) => setTitle(event.currentTarget.value)}
            />
          </DialogPanel>
          <DialogFooter>
            <Button variant="outline" type="button" disabled={saving} onClick={onClose}>
              {gt("Cancel")}
            </Button>
            <Button type="submit" disabled={saving || !title.trim()}>
              {gt("Save")}
            </Button>
          </DialogFooter>
        </form>
      </DialogPopup>
    </Dialog>
  );
}

function SubagentGroup({
  agents,
  total,
  chatTitle,
  forceOpen,
  children,
}: {
  agents: ThreadShell[];
  total: number;
  chatTitle: string;
  forceOpen: boolean;
  children: ReactNode;
}) {
  const gt = useGT();
  const [expanded, setExpanded] = useState(true);
  const open = forceOpen || expanded;
  const groupId = useId();
  const count = agents.length;
  const label =
    (count === total ? "" : count + " / ") +
    gt("{count, plural, one {# subagent} other {# subagents}}", { count: total });
  return (
    <>
      <Button
        size="xs"
        variant="ghost-muted"
        disabled={forceOpen}
        aria-expanded={open}
        aria-controls={open ? groupId : undefined}
        aria-label={gt("{group} in {chat}", { group: label, chat: chatTitle })}
        onClick={() => setExpanded(!expanded)}
      >
        {open ? <ChevronDownIcon /> : <ChevronRightIcon />}
        {label}
        {!open && <CollapsedSubagentStatus agents={agents} />}
      </Button>
      {open && (
        <div
          id={groupId}
          role="group"
          aria-label={chatTitle}
          className="mb-1 ml-4.5 min-w-0 pl-3.5 [&>div]:relative [&>div]:before:absolute [&>div]:before:top-0 [&>div]:before:bottom-1/2 [&>div]:before:-left-3.5 [&>div]:before:w-3 [&>div]:before:rounded-bl-md [&>div]:before:border-border [&>div]:before:border-b [&>div]:before:border-l [&>div:not(:last-child)]:after:absolute [&>div:not(:last-child)]:after:top-[calc(50%-6px)] [&>div:not(:last-child)]:after:bottom-0 [&>div:not(:last-child)]:after:-left-3.5 [&>div:not(:last-child)]:after:border-border [&>div:not(:last-child)]:after:border-l"
        >
          {children}
        </div>
      )}
    </>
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
  closedParent,
  onParent,
  onRename,
  onPin,
  active,
  onOpen,
  onClose,
  onDelete,
}: {
  id: ThreadId;
  chat: ThreadShell | undefined;
  loadFamily: boolean;
  closedParent: boolean;
  onParent: (() => void) | undefined;
  onRename: (() => void) | undefined;
  onPin: (() => void) | undefined;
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
  const discard = async () => {
    const api = readLocalApi();
    if (!api) return;
    const confirmed = await settlePromise(() =>
      api.dialogs.confirm(gt("Discard the unsent message?"), { variant: "destructive" }),
    );
    if (confirmed._tag === "Success" && confirmed.value) discardComposerDraft(threadRef(id));
  };
  return (
    <div
      className={cn(
        "flex min-w-0 items-center rounded-md",
        active ? "bg-sidebar-row-active" : unsent && draftSurfaceClassName,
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
        {agent ? (
          <BotIcon className="size-3.5 text-muted-foreground" />
        ) : (
          <MessagesSquareIcon className="size-4" />
        )}
        <span className="min-w-0 flex-1 text-left">
          <span className="flex items-center gap-1">
            {chat?.pinnedAt && (
              <PinIcon aria-label={gt("Pinned")} className="size-3 text-muted-foreground" />
            )}
            <span className={cn("truncate", agent ? "font-normal" : "font-medium")}>{title}</span>
          </span>
          {unsent && (
            <span className="flex items-center gap-1 text-2xs text-muted-foreground">
              <DraftIndicator />
              <span className="truncate">{preview}</span>
            </span>
          )}
          {agent && !onParent && (
            <span className="block text-2xs text-muted-foreground">{gt("Subagent")}</span>
          )}
          {closedParent && (
            <span className="block text-2xs text-muted-foreground">{gt("Tab closed")}</span>
          )}
        </span>
        {chat && <ApplicationChatStatus chat={chat} active={active} />}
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
              {onClose ? gt("Switch to tab") : agent ? gt("Open subagent") : gt("Open chat")}
            </MenuItem>
          )}
          {onClose && (
            <MenuItem onClick={onClose}>
              <XIcon />
              {gt("Close tab")}
            </MenuItem>
          )}
          {onParent && (
            <MenuItem onClick={onParent}>
              <MessagesSquareIcon />
              {gt("Back to chat")}
            </MenuItem>
          )}
          {onPin && (
            <MenuItem onClick={onPin}>
              {chat?.pinnedAt ? <PinOffIcon /> : <PinIcon />}
              {chat?.pinnedAt ? gt("Unpin") : gt("Pin")}
            </MenuItem>
          )}
          {onRename && (
            <MenuItem onClick={onRename}>
              <PencilIcon />
              {gt("Rename chat")}
            </MenuItem>
          )}
          {unsent && (
            <MenuItem onClick={() => void discard()}>
              <EraserIcon />
              {gt("Discard draft")}
            </MenuItem>
          )}
          {onDelete && (
            <>
              <MenuSeparator />
              <MenuItem
                variant="destructive"
                onClick={onDelete}
                aria-label={gt('Delete chat "{title}"', { title })}
              >
                <Trash2Icon />
                {gt("Delete chat")}
              </MenuItem>
            </>
          )}
        </MenuPopup>
      </Menu>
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
  const { deleteThread, pinThread, confirmAndUnpinThread } = useThreadActions();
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
  const [query, setQuery] = useState("");
  const [expanded, setExpanded] = useState(false);
  const [renaming, setRenaming] = useState<ThreadId | null>(null);
  const { byId, children, owner, parents } = useApplicationChatTree(projectId);
  const shelf = useOlderSettledShelf({
    projectIds: [projectId],
    expanded: !compact,
    visibleCount: byId.size,
  });
  const tabIds = [...opened.keys()].filter((id) => byId.has(id) || (draft && id === hostId));
  const openChats = applicationChatRoots(tabIds, owner);
  const visible = new Set(openChats);
  const recent = [...byId.values()]
    .filter((t) => !visible.has(t.id) && !owner.has(t.id))
    .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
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
    if (id && !visible.has(id) && !owner.has(id) && (byId.has(id) || (draft && id === hostId)))
      closedChats.add(id);
  }
  if (draft && !opened.has(hostId)) closedChats.add(hostId);
  for (const chat of recent) closedChats.add(chat.id);
  const titleOf = (id: ThreadId) => applicationChatTitle(byId.get(id), gt);
  const search = query.trim().toLocaleLowerCase();
  // Subscribe only to changes in the matching set. Typing in another chat
  // should not re-render the entire list when there is no search.
  const matchingDrafts = useComposerDraftStore(
    useShallow((store) => {
      const ids = new Set<ThreadId>();
      if (search) {
        for (const id of [...openChats, ...closedChats]) {
          if (store.getComposerDraft(threadRef(id))?.prompt.toLocaleLowerCase().includes(search))
            ids.add(id);
        }
      }
      return ids;
    }),
  );
  const matches = (id: ThreadId) =>
    !search || titleOf(id).toLocaleLowerCase().includes(search) || matchingDrafts.has(id);
  const matchFamily = (id: ThreadId) => matches(id) || children.get(id)?.some(matches);
  // The sidebar uses sortable fractional keys, not locale-dependent text order.
  const pinned = sortPinnedThreadsByOrderKey(
    openChats.flatMap((id) => {
      const chat = byId.get(id);
      return chat?.pinnedAt ? [chat] : [];
    }),
  );
  const chats = [
    ...pinned.map((chat) => chat.id),
    ...openChats.filter((id) => !byId.get(id)?.pinnedAt),
  ].filter(matchFamily);
  const closed = [...closedChats].filter(matchFamily);
  const closedLimit = compact ? 4 : limit;
  const showClosed = expanded || !!search || openChats.length === 0;
  const show = (id: ThreadId) => showApplicationThread(hostId, id);
  const pin = async (chat: ThreadShell) => {
    const target = threadRef(chat.id);
    const result = chat.pinnedAt ? await confirmAndUnpinThread(target) : await pinThread(target);
    if (result._tag === "Failure")
      toastManager.add({
        type: "error",
        title: chat.pinnedAt ? gt("Failed to unpin thread") : gt("Failed to pin thread"),
      });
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
    const parent = owner.get(id);
    const agent = chat?.lineage.relationshipToParent === "subagent";
    const surfaceId = opened.get(id);
    const editable = chat && !agent && canOperate && !deleting;
    // Deleting a native thread also removes its children. The confirmation path
    // checks the complete family again in case a worker just started.
    const canDelete = editable && chat && !parents.has(id) && !isWorking(chat);
    return (
      <ConversationRow
        key={id}
        id={id}
        chat={chat}
        loadFamily={!!chat && (!agent || !parent)}
        closedParent={!surfaceId && visible.has(id)}
        onParent={parent ? () => show(parent) : undefined}
        onPin={editable && chat && surfaceId ? () => void pin(chat) : undefined}
        onRename={editable && chat?.itemCount ? () => setRenaming(id) : undefined}
        active={panel.isOpen && panel.activeSurfaceId === surfaceId}
        onOpen={() => show(id)}
        onClose={
          surfaceId ? () => useRightPanelStore.getState().closeSurface(host, surfaceId) : undefined
        }
        onDelete={
          canDelete
            ? () => {
                if (id === hostId) application?.guardNavigation(() => void remove(chat));
                else void remove(chat);
              }
            : undefined
        }
      />
    );
  };
  const family = (id: ThreadId) => {
    const agents = children.get(id) ?? [];
    const found = (matches(id) ? agents : agents.filter(matches)).flatMap(
      (child) => byId.get(child) ?? [],
    );
    return (
      <div key={id} className="min-w-0">
        {row(id)}
        {found.length > 0 && (
          <SubagentGroup
            chatTitle={titleOf(id)}
            agents={found}
            total={agents.length}
            forceOpen={!!search}
          >
            {found.map((agent) => row(agent.id))}
          </SubagentGroup>
        )}
      </div>
    );
  };
  const rename = renaming ? byId.get(renaming) : null;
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
        <div className="flex min-w-0 flex-col gap-0.5">
          {!compact && (
            <div className="px-2.5 pb-2">
              <Input
                type="search"
                size="compact"
                value={query}
                onChange={(event) => setQuery(event.currentTarget.value)}
                placeholder={gt("Search chats and subagents")}
                aria-label={gt("Search chats and subagents")}
              />
            </div>
          )}
          {chats.map(family)}
          {closed.length > 0 && (
            <div className="mt-1 border-t border-border/65 pt-1">
              <ThreadDetailsControl
                tone="muted"
                size="sm"
                variant="ghost"
                aria-expanded={showClosed}
                disabled={!!search || openChats.length === 0}
                onClick={() => setExpanded(!expanded)}
              >
                {showClosed ? <ChevronDownIcon /> : <ChevronRightIcon />}
                <span className="flex-1 truncate">{gt("Recently closed")}</span>
                <span className="text-xs">{closed.length}</span>
              </ThreadDetailsControl>
              {showClosed && closed.slice(0, closedLimit).map(family)}
            </div>
          )}
          {!closed.length && !chats.length && (
            <p className="px-2.5 py-2 text-xs text-muted-foreground">{gt("No matching chats")}</p>
          )}
          {compact ? (
            <ThreadDetailsControl size="sm" variant="ghost" tone="muted" onClick={onShowAll}>
              <ListIcon />
              {gt("All chats and subagents")}
            </ThreadDetailsControl>
          ) : shelf.failed ? (
            <Button size="sm" variant="ghost" onClick={shelf.retry}>
              {gt("Try again")}
            </Button>
          ) : (showClosed && closed.length > closedLimit) ||
            shelf.unloadedCount([...byId.values()]) > 0 ? (
            <Button
              size="sm"
              variant="ghost"
              disabled={shelf.loading}
              onClick={() => {
                setExpanded(true);
                if (closed.length <= closedLimit) shelf.grow(shelf.pages + 1);
                setLimit(limit + CHAT_PAGE_SIZE);
              }}
            >
              {gt("Show older chats")}
            </Button>
          ) : null}
        </div>
      </ThreadDetailsSection>
      {rename && canOperate && <RenameChat chat={rename} onClose={() => setRenaming(null)} />}
    </>
  );
}
