import {
  type ThreadShell,
  threadRuntimeIsActive,
} from "@t3tools/client-runtime/single-server/state/models";
import { resolveThreadActivityTimestamp } from "@t3tools/client-runtime/single-server/state/thread-sort";
import { useGT } from "gt-react";
import {
  CircleAlertIcon,
  CircleCheckIcon,
  CircleDashedIcon,
  CircleDotDashedIcon,
  MessageCircleQuestionIcon,
  ShieldQuestionIcon,
} from "lucide-react";
import {
  hasUnseenCompletion,
  resolveSidebarFolderDot,
  resolveSidebarRowStatus,
  resolveThreadLastVisitedAt,
  resolveWorkingStartedAt,
} from "../components/Sidebar.logic";
import { useUiStateStore } from "../uiStateStore";
import { cn } from "../lib/utils";
import { RelativeTimeLabel, WorkingDuration } from "./ThreadTime";

export function isWorking(chat: ThreadShell) {
  return (
    threadRuntimeIsActive(chat.runtime) ||
    chat.pendingBackgroundTasks.length > 0 ||
    ["preparing", "queued", "starting", "running", "waiting"].includes(chat.source.status)
  );
}

// A collapsed branch still reports the most urgent status of its hidden rows.
export function CollapsedSubagentStatus({ agents }: { agents: ThreadShell[] }) {
  const gt = useGT();
  const state = useUiStateStore((store) =>
    resolveSidebarFolderDot(
      agents.map((chat) => ({
        ...chat,
        lastVisitedAt: resolveThreadLastVisitedAt(
          chat.lastVisitedAt,
          store.threadLastVisitedAtById[chat.id],
        ),
      })),
    ),
  );
  if (!state) return null;
  const colors = {
    attention: "text-warning-foreground",
    failed: "text-error-foreground",
    unread: "text-success-foreground",
    working: "text-info-foreground",
  };
  const label =
    state === "working"
      ? gt("Working", { $context: "thread status" })
      : state === "unread"
        ? gt("Done", { $context: "thread status" })
        : state === "failed"
          ? gt("Failed", { $context: "thread status" })
          : gt("Input", { $context: "thread status: needs user input" });
  return (
    <span className={cn("ml-1 inline-flex items-center gap-1 text-2xs", colors[state])}>
      <span className="size-1.5 rounded-full bg-current" />
      {label}
    </span>
  );
}

export function ApplicationChatStatus({
  chat,
  active = false,
}: {
  chat: ThreadShell;
  active?: boolean;
}) {
  const gt = useGT();
  const local = useUiStateStore((s) => s.threadLastVisitedAtById[chat.id]);
  const visited = { ...chat, lastVisitedAt: resolveThreadLastVisitedAt(chat.lastVisitedAt, local) };
  const state = resolveSidebarRowStatus(visited);
  const agent = chat.lineage.relationshipToParent === "subagent";
  const unread = !active && hasUnseenCompletion(visited);
  const icon = "size-3.5 shrink-0";
  const common = "inline-flex shrink-0 items-center gap-1 text-2xs font-medium tabular-nums";
  if (state === "approval")
    return (
      <span className={cn(common, "text-warning-foreground")}>
        <ShieldQuestionIcon className={icon} />
        {gt("Approval", { $context: "thread status: needs approval" })}
      </span>
    );
  if (state === "input")
    return (
      <span className={cn(common, "text-warning-foreground")}>
        <MessageCircleQuestionIcon className={icon} />
        {gt("Input", { $context: "thread status: needs user input" })}
      </span>
    );
  if (state === "waiting")
    return (
      <span className={cn(common, "text-muted-foreground")}>
        <CircleDotDashedIcon className={icon} />
        {gt("Waiting", { $context: "thread status" })}
      </span>
    );
  if (state === "limited" || state === "failed" || chat.source.status === "failed")
    return (
      <span className={cn(common, "text-error-foreground")}>
        <CircleAlertIcon className={icon} />
        {state === "limited"
          ? gt("Limited", { $context: "thread status: usage limited" })
          : gt("Failed", { $context: "thread status" })}
      </span>
    );
  if (isWorking(chat) || state === "working" || state === "preparing")
    return (
      <span className={cn(common, "text-info-foreground")}>
        <CircleDashedIcon className={icon} />
        {gt("Working", { $context: "thread status" })}
        {!agent && <WorkingDuration startedAt={resolveWorkingStartedAt(chat)} />}
      </span>
    );
  if ((agent && chat.latestRun?.status === "completed") || unread)
    return (
      <span
        className={cn(
          common,
          unread || active ? "text-success-foreground" : "text-muted-foreground",
        )}
      >
        <CircleCheckIcon className="size-3.5 text-success-foreground" />
        {gt("Done", { $context: "thread status" })}
      </span>
    );
  if (chat.itemCount === 0) return null;
  return (
    <span className={cn(common, "text-muted-foreground")}>
      <RelativeTimeLabel timestamp={resolveThreadActivityTimestamp(chat)} />
    </span>
  );
}
