import { threadRef } from "@t3tools/client-runtime/single-server/references";
import type { ThreadShell } from "@t3tools/client-runtime/single-server/state/models";
import type { ThreadId, ProjectId } from "@t3tools/contracts/single-server";
import { useGT } from "gt-react";
import {
  ArrowLeftIcon,
  BotIcon,
  ChevronDownIcon,
  ChevronRightIcon,
  MessagesSquareIcon,
} from "lucide-react";
import { useState } from "react";
import { ThreadDetailsControl } from "../components/chat/ThreadDetailsControl";
import { useOpenThreadFamily } from "../components/ThreadRouteView";
import { Button } from "../components/ui/button";
import { useQuietThreadShells } from "../state/entities";
import { useRightPanelStore } from "../rightPanelStore";
import { ApplicationSubagentContext } from "./ApplicationPanel";
import { applicationChatTitle } from "./applicationChatTitle";
import { applicationChatTree } from "./applicationChatTree";
import { ApplicationChatStatus, isWorking } from "./ApplicationChatStatus";

export function showApplicationThread(hostId: ThreadId, id: ThreadId) {
  const panel = useRightPanelStore.getState();
  const host = threadRef(hostId);
  panel.setThreadPanelOpen(host, "popover", false);
  if (id === hostId) panel.open(host, "assistant");
  else panel.openThread(host, id);
}

function ApplicationSubagentHeading({
  chat,
  owner,
  onOpen,
}: {
  chat: ThreadShell;
  owner: ThreadShell | undefined;
  onOpen: () => void;
}) {
  const gt = useGT();
  return (
    <header className="shrink-0 border-b border-border/65 px-4 py-3">
      <div className="flex items-center gap-1.5 text-xs text-muted-foreground">
        <BotIcon className="size-3.5" />
        {gt("Subagent")}
        <span className="flex-1" />
        <ApplicationChatStatus chat={chat} active />
      </div>
      <h2 className="mt-1 line-clamp-2 text-base font-semibold wrap-anywhere">
        {applicationChatTitle(chat, gt)}
      </h2>
      {owner ? (
        <div className="mt-1 flex min-w-0 flex-wrap items-center gap-x-1 text-xs text-muted-foreground">
          <span>{gt("Started in chat")}</span>
          <Button size="xs" variant="ghost" onClick={onOpen} className="max-w-full min-w-0">
            <MessagesSquareIcon />
            <span className="truncate">{applicationChatTitle(owner, gt)}</span>
            <ChevronRightIcon />
          </Button>
        </div>
      ) : (
        <p className="text-xs text-muted-foreground">{gt("Parent chat unavailable")}</p>
      )}
    </header>
  );
}

// Use the same application-scoped tree for links in both directions. Never follow
// an unverified parent id into another application, even during tab restoration.
export function useApplicationChatTree(projectId: ProjectId) {
  return applicationChatTree(useQuietThreadShells(), projectId);
}

export function ApplicationChatWorkers({
  hostId,
  id,
  projectId,
}: {
  hostId: ThreadId;
  id: ThreadId;
  projectId: ProjectId;
}) {
  const gt = useGT();
  const [expanded, setExpanded] = useState(false);
  const { byId, children } = useApplicationChatTree(projectId);
  useOpenThreadFamily(threadRef(id), true);
  const ids = children.get(id);
  if (!ids?.length) return null;
  return (
    <div className="mx-3 shrink-0 border-b border-border/60 pb-1">
      <ThreadDetailsControl
        tone="muted"
        size="sm"
        variant="ghost"
        aria-expanded={expanded}
        onClick={() => setExpanded(!expanded)}
      >
        <BotIcon />
        <span className="flex-1 truncate">{gt("Subagents in this chat")}</span>
        {ids.length}
        {expanded ? <ChevronDownIcon /> : <ChevronRightIcon />}
      </ThreadDetailsControl>
      {expanded && (
        <div className="max-h-32 overflow-y-auto">
          {ids.map((child) => {
            const agent = byId.get(child);
            return agent ? (
              <ThreadDetailsControl
                key={child}
                size="sm"
                variant="ghost"
                onClick={() => showApplicationThread(hostId, child)}
              >
                <BotIcon />
                <span className="flex-1 truncate">{applicationChatTitle(agent, gt)}</span>
                <ApplicationChatStatus chat={agent} />
                <ChevronRightIcon />
              </ThreadDetailsControl>
            ) : null;
          })}
        </div>
      )}
    </div>
  );
}

export function ApplicationSubagentPane({
  hostId,
  id,
  projectId,
  children,
}: {
  hostId: ThreadId;
  id: ThreadId;
  projectId: ProjectId;
  children: React.ReactNode;
}) {
  const { byId, owner } = useApplicationChatTree(projectId);
  const chat = byId.get(id);
  const ownerId = owner.get(id);
  const parent = ownerId ? byId.get(ownerId) : undefined;
  useOpenThreadFamily(threadRef(id), !parent);
  const gt = useGT();
  return (
    <ApplicationSubagentContext value={chat && isWorking(chat) ? "running" : "finished"}>
      {chat && (
        <ApplicationSubagentHeading
          chat={chat}
          owner={parent}
          onOpen={() => {
            if (parent) showApplicationThread(hostId, parent.id);
          }}
        />
      )}
      <div className="flex min-h-0 flex-1 flex-col">{children}</div>
      {parent && (
        <div className="shrink-0 border-t border-border/65 p-2">
          <Button
            variant="ghost-muted"
            size="xs"
            onClick={() => showApplicationThread(hostId, parent.id)}
          >
            <ArrowLeftIcon />
            {gt("Back to chat")}
          </Button>
        </div>
      )}
    </ApplicationSubagentContext>
  );
}
